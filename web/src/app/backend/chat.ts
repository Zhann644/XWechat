import type {
  GatewayEndpoint,
  GatewayEvent,
  GatewayReply,
} from './gateway.js';
import type { StoreClient } from './store.js';
import {
  isGroupVisibility,
  type GroupIdentifier,
  type GroupVisibility,
} from '@/app/domain.js';
import {
  GROUP_PERMISSIONS,
  type GroupPermission,
} from '@shared/group-contract';

export interface BackendMessage {
  readonly id: string;
  readonly sender: string;
  readonly text: string;
  readonly createdAt: number;
  readonly author: string;
  readonly initials: string;
}

export interface BackendConversation {
  readonly id: string;
  readonly name: string;
  readonly gxid: string;
  readonly visibility: GroupVisibility;
  readonly memberCount: number;
  readonly messages: readonly BackendMessage[];
}

export interface ConversationsLoad {
  readonly ok: boolean;
  readonly conversations: readonly BackendConversation[];
  readonly error?: string;
}

export interface MessagesLoad {
  readonly ok: boolean;
  readonly messages: readonly BackendMessage[];
  readonly error?: string;
}

export interface GroupMemberInfo {
  uid: string;
  role: string;
  name: string;
  initials: string;
}

export interface GroupRoleInfo {
  name: string;
  rank: number;
  permissions: GroupPermission[];
}

export interface GroupDetails {
  gid: string;
  name: string;
  gxid: string;
  visibility: GroupVisibility;
  owner: string;
  members: GroupMemberInfo[];
  roles: GroupRoleInfo[];
}

export interface GroupDetailsLoad {
  readonly ok: boolean;
  readonly details?: GroupDetails;
  readonly error?: string;
}

function isText(reply: GatewayReply): reply is GatewayReply & {
  readonly value: string;
} {
  return reply.ok && typeof reply.value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string')
  );
}

function isGroupPermission(value: string): value is GroupPermission {
  return GROUP_PERMISSIONS.includes(value as GroupPermission);
}

function initialsOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ?? '?';
}

function groupPath(gid: string, suffix = ''): string {
  return `/group/${encodeURIComponent(gid)}${suffix}`;
}

export class ChatService {
  readonly #gateway: GatewayEndpoint;
  readonly #store: StoreClient;
  readonly #watchers = new Map<string, (event: GatewayEvent) => void>();
  readonly #nicknames = new Map<string, string>();

  constructor(gateway: GatewayEndpoint, store: StoreClient) {
    this.#gateway = gateway;
    this.#store = store;
    this.#gateway.subscribeEvents((event) => {
      const listener = this.#watchers.get(event.watch);
      if (listener !== undefined) listener(event);
    });
  }

  async loadConversations(): Promise<ConversationsLoad> {
    const groups = await this.#store.readDirAll('/group');
    if (!groups.ok || !isStringArray(groups.value))
      return {
        ok: false,
        conversations: [],
        error: groups.error ?? '无法读取群列表',
      };

    const conversations: BackendConversation[] = [];
    for (const gid of groups.value) {
      const conversation = await this.#loadConversation(gid);
      if (conversation !== undefined) conversations.push(conversation);
    }
    return { ok: true, conversations };
  }

  async loadGroupDetails(gid: string): Promise<GroupDetailsLoad> {
    const [
      nameReply,
      gxidReply,
      visibilityReply,
      ownerReply,
    ] = await Promise.all([
      this.#store.readText(groupPath(gid, '/name')),
      this.#store.readText(groupPath(gid, '/gxid')),
      this.#store.readText(groupPath(gid, '/settings/visibility')),
      this.#store.readText(groupPath(gid, '/owner')),
    ]);
    if (
      !nameReply.ok ||
      !gxidReply.ok ||
      !visibilityReply.ok ||
      !ownerReply.ok
    )
      return {
        ok: false,
        error:
          nameReply.error ??
          gxidReply.error ??
          visibilityReply.error ??
          ownerReply.error ??
          '无法读取群设置',
      };

    const roleNames = await this.#store.readDirAll(
      groupPath(gid, '/settings/roles'),
    );
    if (!roleNames.ok || !isStringArray(roleNames.value))
      return {
        ok: false,
        error: roleNames.error ?? '无法读取群角色',
      };

    const roles: GroupRoleInfo[] = [];
    for (const roleName of roleNames.value) {
      const [rankReply, permissionsReply] = await Promise.all([
        this.#store.readText(
          groupPath(
            gid,
            `/settings/roles/${encodeURIComponent(roleName)}/rank`,
          ),
        ),
        this.#store.readDirAll(
          groupPath(
            gid,
            `/settings/roles/${encodeURIComponent(roleName)}/permissions`,
          ),
        ),
      ]);
      if (
        !rankReply.ok ||
        !isText(rankReply) ||
        !permissionsReply.ok ||
        !isStringArray(permissionsReply.value)
      )
        return {
          ok: false,
          error:
            rankReply.error ??
            permissionsReply.error ??
            '无法读取角色权限',
        };
      const rank = Number(rankReply.value);
      roles.push({
        name: roleName,
        rank: Number.isFinite(rank) ? rank : 0,
        permissions: permissionsReply.value.filter(isGroupPermission),
      });
    }
    roles.sort((left, right) => right.rank - left.rank);

    const memberUids = await this.#store.readDirAll(
      groupPath(gid, '/members'),
    );
    if (!memberUids.ok || !isStringArray(memberUids.value))
      return {
        ok: false,
        error: memberUids.error ?? '无法读取群成员',
      };

    const owner = isText(ownerReply) ? ownerReply.value : '';
    const members: GroupMemberInfo[] = [];
    for (const uid of memberUids.value) {
      const roleReply = await this.#store.readText(
        groupPath(gid, `/members/${encodeURIComponent(uid)}`),
      );
      if (!isText(roleReply))
        return {
          ok: false,
          error: roleReply.error ?? '无法读取成员角色',
        };
      const name = await this.nickname(uid);
      members.push({
        uid,
        role: roleReply.value,
        name,
        initials: initialsOf(name),
      });
    }

    const roleRanks = new Map(roles.map((role) => [role.name, role.rank]));
    members.sort((left, right) => {
      if (left.uid === owner) return -1;
      if (right.uid === owner) return 1;
      const byRank =
        (roleRanks.get(right.role) ?? 0) - (roleRanks.get(left.role) ?? 0);
      if (byRank !== 0) return byRank;
      return left.name.localeCompare(right.name);
    });

    const visibilityText = isText(visibilityReply)
      ? visibilityReply.value
      : '';
    const visibility = isGroupVisibility(visibilityText)
      ? visibilityText
      : 'private';
    return {
      ok: true,
      details: {
        gid,
        name: isText(nameReply) ? nameReply.value : '',
        gxid: isText(gxidReply) ? gxidReply.value : '',
        visibility,
        owner,
        members,
        roles,
      },
    };
  }

  async loadMessages(gid: string): Promise<MessagesLoad> {
    const listed = await this.#store.readDirAll(groupPath(gid, '/messages'));
    if (!listed.ok || !isStringArray(listed.value))
      return {
        ok: false,
        messages: [],
        error: listed.error ?? '无法读取消息列表',
      };

    const messages: BackendMessage[] = [];
    for (const mid of listed.value) {
      const message = await this.#loadMessage(gid, mid);
      if (message !== undefined) messages.push(message);
    }
    return { ok: true, messages };
  }

  async sendMessage(gid: string, text: string): Promise<GatewayReply> {
    const opened = await this.#store.open(
      groupPath(gid, '/messages'),
      true,
      true,
    );
    if (!opened.ok) return opened;

    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, text, false);
    if (!written.ok) {
      await this.#store.close(fd);
      return written;
    }

    const mid = await this.#store.readTextFd(fd);
    await this.#store.close(fd);
    return mid;
  }

  async createGroup(
    name: string,
    gxid: string,
    visibility: GroupVisibility,
  ): Promise<GatewayReply> {
    if (name.trim() === '')
      return { ok: false, error: '请输入群聊名称' };
    if (gxid.trim() !== '' && gxid.trim().length < 11)
      return { ok: false, error: 'GXID 至少需要 11 个字符' };
    if (visibility === 'public' && gxid.trim() === '')
      return { ok: false, error: '公开群需要填写群号 GXID' };

    const opened = await this.#store.open('/group/create', true, false);
    if (!opened.ok) return opened;

    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const gidReply = await this.#store.readTextFd(fd);
    await this.#store.close(fd);
    if (
      !gidReply.ok ||
      typeof gidReply.value !== 'string' ||
      gidReply.value === ''
    )
      return { ok: false, error: gidReply.error ?? '无法创建群聊' };

    const gid = gidReply.value;
    const named = await this.writeGroupField(gid, '/name', name);
    if (!named.ok) return named;

    const trimmedGxid = gxid.trim();
    if (trimmedGxid !== '') {
      const gxidResult = await this.writeGroupField(
        gid,
        '/gxid',
        trimmedGxid,
      );
      if (!gxidResult.ok) return gxidResult;
    }

    const visibilityResult = await this.writeGroupField(
      gid,
      '/settings/visibility',
      visibility,
    );
    if (!visibilityResult.ok) return visibilityResult;
    if (visibility === 'public') {
      const selfJoin = await this.grantSelfJoin(gid);
      if (!selfJoin.ok) return selfJoin;
    }
    return { ok: true, value: gid };
  }

  async joinPublicGroup(gxid: string): Promise<GatewayReply> {
    const gid = await this.resolveGroupGid({ kind: 'gxid', gxid });
    if (gid === undefined) return { ok: false, error: '找不到该公开群聊' };

    const invite = await this.createInvite(gid);
    if (!invite.ok || typeof invite.value !== 'string' || invite.value === '')
      return { ok: false, error: invite.error ?? '公开群加入失败' };
    return this.redeemInvite(gid, invite.value);
  }

  async joinGroup(
    identifier: GroupIdentifier,
    code: string,
  ): Promise<GatewayReply> {
    if (code.trim() === '')
      return { ok: false, error: '请输入邀请码' };
    const gid = await this.resolveGroupGid(identifier);
    if (gid === undefined) return { ok: false, error: '找不到该群聊' };
    return this.redeemInvite(gid, code);
  }

  async updateGroupName(gid: string, name: string): Promise<GatewayReply> {
    return this.writeGroupField(gid, '/name', name);
  }

  async updateGroupGxid(gid: string, gxid: string): Promise<GatewayReply> {
    const value = gxid.trim();
    if (value !== '' && value.length < 11)
      return { ok: false, error: 'GXID 至少需要 11 个字符' };
    return this.writeGroupField(gid, '/gxid', value);
  }

  async updateGroupVisibility(
    gid: string,
    visibility: GroupVisibility,
  ): Promise<GatewayReply> {
    return this.writeGroupField(
      gid,
      '/settings/visibility',
      visibility,
    );
  }

  async setGroupSelfJoin(
    gid: string,
    enabled: boolean,
  ): Promise<GatewayReply> {
    return this.setRolePermission(
      gid,
      'visitor',
      'invites.manage',
      enabled,
    );
  }

  async setRolePermission(
    gid: string,
    role: string,
    permission: GroupPermission,
    enabled: boolean,
  ): Promise<GatewayReply> {
    const suffix = `/settings/roles/${encodeURIComponent(role)}/permissions/${encodeURIComponent(permission)}`;
    if (enabled) return this.writeGroupField(gid, suffix, '');
    return this.#store.unlink(groupPath(gid, suffix));
  }

  async updateMemberRole(
    gid: string,
    uid: string,
    role: string,
  ): Promise<GatewayReply> {
    return this.writeGroupField(
      gid,
      `/members/${encodeURIComponent(uid)}`,
      role,
    );
  }

  async setRoleRank(
    gid: string,
    role: string,
    rank: number,
  ): Promise<GatewayReply> {
    if (role === '' || role === 'owner')
      return { ok: false, error: '角色名无效' };
    if (!Number.isInteger(rank) || rank < 0 || rank > 999)
      return { ok: false, error: 'rank 必须是 0 到 999 的整数' };
    return this.writeGroupFieldWriteOnly(
      gid,
      `/settings/roles/${encodeURIComponent(role)}/rank`,
      String(rank),
    );
  }

  async renameRole(
    gid: string,
    from: string,
    to: string,
  ): Promise<GatewayReply> {
    const next = to.trim();
    if (next === '' || next === 'owner')
      return { ok: false, error: '角色名无效' };
    return this.#store.rename(
      groupPath(gid, `/settings/roles/${encodeURIComponent(from)}`),
      groupPath(gid, `/settings/roles/${encodeURIComponent(next)}`),
    );
  }

  async deleteRole(gid: string, role: string): Promise<GatewayReply> {
    return this.#store.rmdir(
      groupPath(gid, `/settings/roles/${encodeURIComponent(role)}`),
    );
  }

  private async redeemInvite(
    gid: string,
    code: string,
  ): Promise<GatewayReply> {
    const opened = await this.#store.open(
      groupPath(
        gid,
        `/invites/${encodeURIComponent(code)}`,
      ),
      false,
      true,
    );
    if (!opened.ok) return opened;

    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, '', false);
    const closed = await this.#store.close(fd);
    if (!written.ok) return written;
    if (!closed.ok) return closed;
    return { ok: true, value: gid };
  }

  private async createInvite(gid: string): Promise<GatewayReply> {
    const opened = await this.#store.open(
      groupPath(gid, '/invites'),
      true,
      true,
    );
    if (!opened.ok) return opened;

    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, '', false);
    if (!written.ok) {
      await this.#store.close(fd);
      return written;
    }

    const invite = await this.#store.readTextFd(fd);
    await this.#store.close(fd);
    return invite;
  }

  private async resolveGroupGid(
    identifier: GroupIdentifier,
  ): Promise<string | undefined> {
    if (identifier.kind === 'gid') {
      const gid = identifier.gid.trim();
      return gid === '' ? undefined : gid;
    }

    const gxid = identifier.gxid.trim();
    if (gxid === '') return undefined;
    const gidReply = await this.#store.readText(
      `/group/gidof/${encodeURIComponent(gxid)}`,
    );
    if (isText(gidReply) && gidReply.value !== '') return gidReply.value;
    return undefined;
  }

  private async writeGroupField(
    gid: string,
    suffix: string,
    value: string,
  ): Promise<GatewayReply> {
    const opened = await this.#store.open(
      groupPath(gid, suffix),
      true,
      true,
    );
    if (!opened.ok) return opened;

    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, value, false);
    const closed = await this.#store.close(fd);
    if (!written.ok) return written;
    if (!closed.ok) return closed;
    return { ok: true };
  }

  private async writeGroupFieldWriteOnly(
    gid: string,
    suffix: string,
    value: string,
  ): Promise<GatewayReply> {
    const opened = await this.#store.open(
      groupPath(gid, suffix),
      false,
      true,
    );
    if (!opened.ok) return opened;

    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, value, false);
    const closed = await this.#store.close(fd);
    if (!written.ok) return written;
    if (!closed.ok) return closed;
    return { ok: true };
  }

  private async grantSelfJoin(gid: string): Promise<GatewayReply> {
    return this.writeGroupField(
      gid,
      '/settings/roles/visitor/permissions/invites.manage',
      '',
    );
  }

  async watchMessages(
    gid: string,
    listener: (event: GatewayEvent) => void,
  ): Promise<GatewayReply> {
    const watched = await this.#store.watch(
      groupPath(gid, '/messages'),
      false,
    );
    if (!watched.ok) return watched;

    const fd = watched.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid watch descriptor' };

    this.#watchers.set(fd, listener);
    return { ok: true, value: fd };
  }

  async unwatch(watchFd: string): Promise<GatewayReply> {
    this.#watchers.delete(watchFd);
    return this.#store.close(watchFd);
  }

  async #loadConversation(
    gid: string,
  ): Promise<BackendConversation | undefined> {
    const nameReply = await this.#store.readText(groupPath(gid, '/name'));
    const rawName = isText(nameReply) ? nameReply.value : '';
    const name = rawName.trim() === '' ? gid : rawName;
    const gxidReply = await this.#store.readText(groupPath(gid, '/gxid'));
    const gxid = isText(gxidReply) ? gxidReply.value : '';
    const visibilityReply = await this.#store.readText(
      groupPath(gid, '/settings/visibility'),
    );
    const visibility =
      isText(visibilityReply) && isGroupVisibility(visibilityReply.value)
        ? visibilityReply.value
        : 'private';
    const members = await this.#store.readDirAll(
      groupPath(gid, '/members'),
    );
    const memberCount =
      members.ok && isStringArray(members.value) ? members.value.length : 0;
    const loaded = await this.loadMessages(gid);
    return {
      id: gid,
      name,
      gxid,
      visibility,
      memberCount,
      messages: loaded.ok ? loaded.messages : [],
    };
  }

  async #loadMessage(
    gid: string,
    mid: string,
  ): Promise<BackendMessage | undefined> {
    const bodyPath = groupPath(
      gid,
      `/messages/${encodeURIComponent(mid)}/body`,
    );
    const senderPath = groupPath(
      gid,
      `/messages/${encodeURIComponent(mid)}/sender`,
    );
    const createdAtPath = groupPath(
      gid,
      `/messages/${encodeURIComponent(mid)}/createdAt`,
    );

    const [body, sender, createdAt] = await Promise.all([
      this.#store.readText(bodyPath),
      this.#store.readText(senderPath),
      this.#store.readText(createdAtPath),
    ]);
    if (!isText(body) || !isText(sender)) return undefined;

    const timestamp = isText(createdAt) ? Number(createdAt.value) : 0;
    const author = await this.nickname(sender.value);
    return {
      id: mid,
      sender: sender.value,
      text: body.value,
      createdAt: Number.isFinite(timestamp) ? timestamp : 0,
      author,
      initials: initialsOf(author),
    };
  }

  private async nickname(uid: string): Promise<string> {
    const cached = this.#nicknames.get(uid);
    if (cached !== undefined) return cached;

    const reply = await this.#store.readText(
      `/account/${encodeURIComponent(uid)}/nickname`,
    );
    const name = isText(reply) && reply.value.trim() !== ''
      ? reply.value
      : uid;
    this.#nicknames.set(uid, name);
    return name;
  }
}
