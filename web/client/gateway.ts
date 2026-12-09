import {
  OPEN_READ,
  OPEN_WRITE,
  OVERWRITE,
  READWRITE,
  READDIR_ALL,
  decodeText,
  encodeText,
  fail,
  isRecord,
  ok,
  target,
} from './protocol.js';
import type {
  ClientFrame,
  ClientRequest,
  Credential,
  InnerResult,
  OuterResult,
  Outcome,
  ReadDirOptions,
  ReadOptions,
  StoreOptions,
  WatchEvent,
  WatchOptions,
} from './protocol.js';

/**
 * 浏览器里的 gateway 协议客户端：直接连 gateway 的 WebSocket /ws，
 * 帧格式与 CLI 完全一致。所有高层操作都只通过 gateway 的路径/动作完成。
 */

const CALL_TIMEOUT_MS = 15000;
export const DEFAULT_GATEWAY_URL = 'ws://127.0.0.1:3081/ws';

/**
 * 从静态服务的 /api/config 读取 gateway URL；静态服务不可达或配置非法时
 * 回退到本机默认值。重连时重新读取，方便改配置后重启静态服务。
 */
export async function resolveGatewayUrl(): Promise<string> {
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    if (!response.ok) return DEFAULT_GATEWAY_URL;
    const value: unknown = await response.json();
    if (!isRecord(value)) return DEFAULT_GATEWAY_URL;
    const gatewayUrl = value['gatewayUrl'];
    if (typeof gatewayUrl === 'string' && isWebSocketUrl(gatewayUrl))
      return gatewayUrl;
  } catch {
    /* fall through */
  }
  return DEFAULT_GATEWAY_URL;
}

function isWebSocketUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'ws:' || url.protocol === 'wss:';
  } catch {
    return false;
  }
}

export class GatewaySocket {
  private readonly socket: WebSocket;
  private readonly pending = new Map<string, (result: OuterResult) => void>();
  private readonly watchListeners = new Map<
    string,
    (event: WatchEvent) => void
  >();
  private sequence = 0;

  private constructor(socket: WebSocket, onClose?: () => void) {
    this.socket = socket;
    socket.addEventListener('message', (event) => this.onMessage(event.data));
    socket.addEventListener('close', () => {
      this.failPending('gateway disconnected');
      this.watchListeners.clear();
      onClose?.();
    });
    socket.addEventListener('error', () => {
      this.failPending('gateway connection error');
      this.watchListeners.clear();
    });
  }

  /** 订阅某个 watch fd 的主动推送；返回取消订阅函数。 */
  onWatch(fd: string, listener: (event: WatchEvent) => void): () => void {
    this.watchListeners.set(fd, listener);
    return () => {
      if (this.watchListeners.get(fd) === listener)
        this.watchListeners.delete(fd);
    };
  }

  static connect(
    url: string,
    onClose?: () => void,
  ): Promise<GatewaySocket | string> {
    return new Promise((resolve) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch (error) {
        resolve(`cannot open websocket: ${String(error)}`);
        return;
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          socket.close();
        } catch {
          /* ignore */
        }
        resolve('websocket connect timeout');
      }, 5000);

      const done = (value: GatewaySocket | string): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };

      socket.addEventListener(
        'open',
        () => done(new GatewaySocket(socket, onClose)),
        { once: true },
      );
      socket.addEventListener(
        'error',
        () => done('cannot connect to gateway'),
        { once: true },
      );
      socket.addEventListener(
        'close',
        () => done('gateway closed the connection'),
        { once: true },
      );
    });
  }

  get connected(): boolean {
    return this.socket.readyState === 1;
  }

  close(): void {
    try {
      this.socket.close();
    } catch {
      /* ignore */
    }
  }

  call(request: ClientRequest, credential?: Credential): Promise<OuterResult> {
    return new Promise((resolve) => {
      if (this.socket.readyState !== 1) {
        resolve({ ok: false, error: 'gateway disconnected' });
        return;
      }

      this.sequence += 1;
      const id = `c${this.sequence}`;
      const frame: ClientFrame =
        credential === undefined
          ? { kind: 'call', id, request }
          : { kind: 'call', id, request, credential };

      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        resolve({ ok: false, error: 'gateway call timeout' });
      }, CALL_TIMEOUT_MS);

      this.pending.set(id, (result) => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(result);
      });

      try {
        this.socket.send(JSON.stringify(frame));
      } catch {
        this.pending.delete(id);
        clearTimeout(timer);
        resolve({ ok: false, error: 'gateway write failed' });
      }
    });
  }

  private onMessage(data: unknown): void {
    if (typeof data !== 'string') {
      this.failPending('invalid gateway response');
      return;
    }
    let frame: unknown;
    try {
      frame = JSON.parse(data);
    } catch {
      this.failPending('invalid gateway frame');
      return;
    }
    if (!isRecord(frame)) {
      this.failPending('invalid gateway frame');
      return;
    }
    if (frame['kind'] === 'error') {
      const error = frame['error'];
      this.failPending(
        typeof error === 'string' ? error : 'gateway reported an error',
      );
      return;
    }
    if (frame['kind'] === 'event') {
      const watch = frame['watch'];
      const event = frame['event'];
      if (typeof watch !== 'string' || !isWatchEvent(event)) return;
      const listener = this.watchListeners.get(watch);
      if (listener === undefined) return;
      try {
        listener(event);
      } catch {
        /* 单个监听器异常不影响连接。 */
      }
      return;
    }
    if (frame['kind'] !== 'return') return;

    const id = frame['id'];
    const result = frame['result'];
    if (typeof id !== 'string' || !isOuterResult(result)) return;
    this.pending.get(id)?.(result);
  }

  private failPending(error: string): void {
    for (const [id, settle] of [...this.pending]) {
      this.pending.delete(id);
      settle({ ok: false, error });
    }
  }
}

export type WatchHandle = {
  readonly fd: string;
  close(): Promise<Outcome<void>>;
};

export type Profile = {
  readonly uid: string;
  readonly uxid: string;
  readonly nickname: string;
  readonly email: string;
};

export type GroupSettingsInfo = {
  readonly visibility: string;
  readonly memberRole: string;
  readonly nonMemberRole: string;
  readonly formerOwnerRole: string;
  readonly roles: readonly RoleInfo[];
};

export type RoleInfo = {
  readonly name: string;
  readonly rank: number;
  readonly permissions: readonly string[];
};

export type MemberInfo = {
  readonly uid: string;
  readonly role: string;
};

export type MessageInfo = {
  readonly mid: string;
  readonly body: string;
  readonly sender: string;
  readonly createdAt: string;
};

export type InviteInfo = {
  readonly code: string;
  readonly createdBy: string;
  readonly expiresAt: string;
};

export type ApplicationInfo = {
  readonly uid: string;
  readonly status: string;
};

export class XwechatClient {
  private readonly gateway: GatewaySocket;
  private credential: Credential | undefined;

  constructor(gateway: GatewaySocket) {
    this.gateway = gateway;
  }

  get currentCredential(): Credential | undefined {
    return this.credential;
  }

  get connected(): boolean {
    return this.gateway.connected;
  }

  setCredential(credential: Credential | undefined): void {
    this.credential = credential;
  }

  close(): void {
    this.gateway.close();
  }

  // ----- account

  async guestToken(force = false): Promise<Outcome<Credential>> {
    if (this.credential !== undefined) {
      if (this.credential.uid !== '') return fail('already logged in');
      if (!force) return ok(this.credential);
    }

    const fd = await this.open('/account/token', OPEN_READ, undefined);
    if (!fd.ok) return fd;
    const read = await this.read(fd.value);
    const closed = await this.closeFd(fd.value);
    if (!read.ok) return read;
    if (!closed.ok) return closed;
    if (read.value === '') return fail('invalid guest token');

    const credential: Credential = { uid: '', token: read.value };
    this.credential = credential;
    return ok(credential);
  }

  async register(password: string): Promise<Outcome<Credential>> {
    if (password === '') return fail('password required');
    const guest = await this.guestToken();
    if (!guest.ok) return guest;

    const written = await this.writeTextPath(
      '/account/register',
      guest.value,
      password,
    );
    if (!written.ok) return written;

    return this.continueSession(guest.value);
  }

  async login(
    identifier: string,
    password: string,
  ): Promise<Outcome<Credential>> {
    if (identifier === '') return fail('uid or uxid required');
    if (password === '') return fail('password required');

    const guest = await this.guestToken();
    if (!guest.ok) return guest;

    let targetUid = identifier;
    if (isSegment(identifier)) {
      const resolved = await this.readTextPath(
        `/account/uidof/${identifier}`,
        guest.value,
      );
      if (resolved.ok && resolved.value !== '') targetUid = resolved.value;
    }

    const written = await this.writeTextPath(
      '/account/login',
      {
        uid: targetUid,
        token: guest.value.token,
      },
      password,
    );
    if (!written.ok) return written;

    return this.continueSession({
      uid: targetUid,
      token: guest.value.token,
    });
  }

  async continueSession(
    credential: Credential | undefined = this.credential,
  ): Promise<Outcome<Credential>> {
    if (credential === undefined) return fail('not logged in');

    const fd = await this.open('/account/continue', READWRITE, credential);
    if (!fd.ok) return fd;

    const renewed = await this.write(fd.value, '');
    const closed = await this.closeFd(fd.value);
    if (!renewed.ok) return renewed;
    if (!closed.ok) return closed;

    const uid = await this.readTextPath('/account/continue/uid', credential);
    if (!uid.ok) return uid;
    const token = await this.readTextPath(
      '/account/continue/token',
      credential,
    );
    if (!token.ok) return token;
    if (uid.value === '' || token.value === '') return fail('invalid session');

    const session: Credential = { uid: uid.value, token: token.value };
    this.credential = session;
    return ok(session);
  }

  async logout(): Promise<Outcome<void>> {
    if (this.credential === undefined) return fail('not logged in');
    const written = await this.writeTextPath(
      '/account/logout',
      this.credential,
      '',
    );
    if (!written.ok) return written;
    this.credential = undefined;
    return ok(undefined);
  }

  async deleteAccount(): Promise<Outcome<void>> {
    const credential = this.credential;
    if (credential === undefined || credential.uid === '')
      return fail('not logged in');

    const removed = await this.rmdir(`/account/${credential.uid}`, credential);
    if (!removed.ok) return removed;
    this.credential = undefined;
    return ok(undefined);
  }

  async readProfile(): Promise<Outcome<Profile>> {
    const credential = this.credential;
    if (credential === undefined || credential.uid === '')
      return fail('not logged in');

    const uid = credential.uid;
    const nickname = await this.readTextPath(
      `/account/${uid}/nickname`,
      credential,
    );
    if (!nickname.ok) return nickname;
    const uxid = await this.readTextPath(`/account/${uid}/uxid`, credential);
    if (!uxid.ok) return uxid;
    const email = await this.readTextPath(`/account/${uid}/email`, credential);
    if (!email.ok) return email;

    return ok({
      uid,
      uxid: uxid.value,
      nickname: nickname.value,
      email: email.value,
    });
  }

  async setProfileField(
    field: 'uxid' | 'nickname' | 'email',
    value: string,
  ): Promise<Outcome<void>> {
    const credential = this.credential;
    if (credential === undefined || credential.uid === '')
      return fail('not logged in');
    return this.writeTextPath(
      `/account/${credential.uid}/${field}`,
      credential,
      value,
    );
  }

  async changePassword(password: string): Promise<Outcome<void>> {
    const credential = this.credential;
    if (credential === undefined || credential.uid === '')
      return fail('not logged in');
    if (password === '') return fail('password required');
    return this.writeTextPath(
      `/account/${credential.uid}/password`,
      credential,
      password,
    );
  }

  async listAccounts(): Promise<Outcome<string[]>> {
    if (this.credential === undefined) return fail('not logged in');
    return this.readDirPath('/account', this.credential);
  }

  // ----- group basics

  async resolveGroup(identifier: string): Promise<Outcome<string>> {
    if (identifier === '') return fail('gid or gxid required');
    if (!isSegment(identifier)) return fail('invalid group identifier');
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const found = await this.readTextPath(
      `/group/gidof/${identifier}`,
      credential.value,
    );
    if (found.ok && found.value !== '') return found;
    return ok(identifier);
  }

  async createGroup(): Promise<Outcome<string>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readTextPath('/group/create', credential.value);
  }

  async listMyGroups(): Promise<Outcome<string[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readDirPath('/group', credential.value);
  }

  async discoverGroups(): Promise<Outcome<string[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readDirPath('/group/discover', credential.value);
  }

  async readGroupField(
    gid: string,
    field: 'name' | 'gxid' | 'owner',
  ): Promise<Outcome<string>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readTextPath(`/group/${gid}/${field}`, credential.value);
  }

  async setGroupName(gid: string, name: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.writeTextPath(`/group/${gid}/name`, credential.value, name);
  }

  async setGroupGxid(gid: string, gxid: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.writeTextPath(`/group/${gid}/gxid`, credential.value, gxid);
  }

  async transferOwner(gid: string, uid: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.writeTextPath(`/group/${gid}/owner`, credential.value, uid);
  }

  async leaveGroup(gid: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.unlink(
      `/group/${gid}/members/${credential.value.uid}`,
      credential.value,
    );
  }

  async dissolveGroup(gid: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.rmdir(`/group/${gid}`, credential.value);
  }

  async readGroupNodes(gid: string): Promise<Outcome<string[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readDirPath(`/group/${gid}`, credential.value);
  }

  // ----- settings

  async readSettings(gid: string): Promise<Outcome<GroupSettingsInfo>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const visibility = await this.readTextPath(
      `/group/${gid}/settings/visibility`,
      credential.value,
    );
    if (!visibility.ok) return visibility;
    const memberRole = await this.readTextPath(
      `/group/${gid}/settings/memberRole`,
      credential.value,
    );
    if (!memberRole.ok) return memberRole;
    const nonMemberRole = await this.readTextPath(
      `/group/${gid}/settings/nonMemberRole`,
      credential.value,
    );
    if (!nonMemberRole.ok) return nonMemberRole;
    const formerOwnerRole = await this.readTextPath(
      `/group/${gid}/settings/formerOwnerRole`,
      credential.value,
    );
    if (!formerOwnerRole.ok) return formerOwnerRole;
    const roles = await this.listRoles(gid);
    if (!roles.ok) return roles;

    return ok({
      visibility: visibility.value,
      memberRole: memberRole.value,
      nonMemberRole: nonMemberRole.value,
      formerOwnerRole: formerOwnerRole.value,
      roles: roles.value,
    });
  }

  async readSetting(
    gid: string,
    field: 'visibility' | 'memberRole' | 'nonMemberRole' | 'formerOwnerRole',
  ): Promise<Outcome<string>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readTextPath(
      `/group/${gid}/settings/${field}`,
      credential.value,
    );
  }

  async setSetting(
    gid: string,
    field: 'visibility' | 'memberRole' | 'nonMemberRole' | 'formerOwnerRole',
    value: string,
  ): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.writeTextPath(
      `/group/${gid}/settings/${field}`,
      credential.value,
      value,
    );
  }

  async listRoles(gid: string): Promise<Outcome<RoleInfo[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const names = await this.readDirPath(
      `/group/${gid}/settings/roles`,
      credential.value,
    );
    if (!names.ok) return names;

    const roles: RoleInfo[] = [];
    for (const name of names.value) {
      const role = await this.getRole(gid, name);
      if (!role.ok) return role;
      roles.push(role.value);
    }
    return ok(roles);
  }

  async getRole(gid: string, name: string): Promise<Outcome<RoleInfo>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const rank = await this.readTextPath(
      `/group/${gid}/settings/roles/${name}/rank`,
      credential.value,
    );
    if (!rank.ok) return rank;
    const permissions = await this.readDirPath(
      `/group/${gid}/settings/roles/${name}/permissions`,
      credential.value,
    );
    if (!permissions.ok) return permissions;

    const parsed = Number(rank.value);
    if (!Number.isInteger(parsed)) return fail('invalid role rank');
    return ok({ name, rank: parsed, permissions: permissions.value });
  }

  async setRoleRank(
    gid: string,
    name: string,
    rank: number,
  ): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    if (!isSegment(name)) return fail('invalid role name');
    return this.writeTextPath(
      `/group/${gid}/settings/roles/${name}/rank`,
      credential.value,
      String(rank),
    );
  }

  async addRolePermission(
    gid: string,
    name: string,
    permission: string,
  ): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    if (!isSegment(name) || !isPermission(permission))
      return fail('invalid role or permission');
    return this.writeTextPath(
      `/group/${gid}/settings/roles/${name}/permissions/${permission}`,
      credential.value,
      '',
    );
  }

  async removeRolePermission(
    gid: string,
    name: string,
    permission: string,
  ): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    if (!isSegment(name) || !isPermission(permission))
      return fail('invalid role or permission');
    return this.unlink(
      `/group/${gid}/settings/roles/${name}/permissions/${permission}`,
      credential.value,
    );
  }

  // ----- members

  async listMembers(gid: string): Promise<Outcome<MemberInfo[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const members = await this.readDirPath(
      `/group/${gid}/members`,
      credential.value,
    );
    if (!members.ok) return members;

    const result: MemberInfo[] = [];
    for (const uid of members.value) {
      const role = await this.readTextPath(
        `/group/${gid}/members/${uid}`,
        credential.value,
      );
      if (!role.ok) return role;
      result.push({ uid, role: role.value });
    }
    return ok(result);
  }

  async setMemberRole(
    gid: string,
    uid: string,
    role: string,
  ): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    if (!isSegment(uid) || !isSegment(role)) return fail('invalid member role');
    return this.writeTextPath(
      `/group/${gid}/members/${uid}`,
      credential.value,
      role,
    );
  }

  async removeMember(gid: string, uid: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.unlink(`/group/${gid}/members/${uid}`, credential.value);
  }

  // ----- messages

  async sendMessage(gid: string, body: string): Promise<Outcome<string>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    if (body === '') return fail('message body required');
    return this.writeAndReadText(
      `/group/${gid}/messages`,
      credential.value,
      body,
    );
  }

  async listMessages(
    gid: string,
    offset = 0,
    limit = 50,
  ): Promise<Outcome<string[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readDirPath(`/group/${gid}/messages`, credential.value, {
      offset,
      limit,
    });
  }

  async readMessage(gid: string, mid: string): Promise<Outcome<MessageInfo>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const body = await this.readTextPath(
      `/group/${gid}/messages/${mid}/body`,
      credential.value,
    );
    if (!body.ok) return body;
    const sender = await this.readTextPath(
      `/group/${gid}/messages/${mid}/sender`,
      credential.value,
    );
    if (!sender.ok) return sender;
    const createdAt = await this.readTextPath(
      `/group/${gid}/messages/${mid}/createdAt`,
      credential.value,
    );
    if (!createdAt.ok) return createdAt;

    return ok({
      mid,
      body: body.value,
      sender: sender.value,
      createdAt: createdAt.value,
    });
  }

  /**
   * 订阅消息目录。gateway 会在同一 WebSocket 上主动推
   * `{kind:'event', watch:fd, event}`；close 时取消监听并 close fd。
   */
  async watch(
    path: string,
    listener: (event: WatchEvent) => void,
    options: WatchOptions = { recursive: false },
  ): Promise<Outcome<WatchHandle>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const inner = unwrap(
      await this.gateway.call(
        { name: 'watch', args: [target(path), options] },
        credential.value,
      ),
    );
    if (!inner.ok) return inner;
    if (typeof inner.value !== 'string') return fail('invalid watch response');

    const fd = inner.value;
    const off = this.gateway.onWatch(fd, listener);
    return ok({
      fd,
      close: async () => {
        off();
        return this.closeFd(fd);
      },
    });
  }

  // ----- invites

  async createInvite(gid: string): Promise<Outcome<string>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.writeAndReadText(`/group/${gid}/invites`, credential.value, '');
  }

  async listInvites(gid: string): Promise<Outcome<string[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readDirPath(`/group/${gid}/invites`, credential.value);
  }

  async getInvite(gid: string, code: string): Promise<Outcome<InviteInfo>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    if (!isSegment(code)) return fail('invalid invite code');

    const createdBy = await this.readTextPath(
      `/group/${gid}/invites/${code}/createdBy`,
      credential.value,
    );
    if (!createdBy.ok) return createdBy;
    const expiresAt = await this.readTextPath(
      `/group/${gid}/invites/${code}/expiresAt`,
      credential.value,
    );
    if (!expiresAt.ok) return expiresAt;
    return ok({
      code,
      createdBy: createdBy.value,
      expiresAt: expiresAt.value,
    });
  }

  async revokeInvite(gid: string, code: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.unlink(`/group/${gid}/invites/${code}`, credential.value);
  }

  async redeemInvite(gid: string, code: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    if (!isSegment(code)) return fail('invalid invite code');
    return this.writeTextPath(
      `/group/${gid}/invites/${code}`,
      credential.value,
      '',
    );
  }

  // ----- applications

  async applyToGroup(gid: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.writeTextPath(
      `/group/${gid}/applications/${credential.value.uid}`,
      credential.value,
      'pending',
    );
  }

  async listApplications(gid: string): Promise<Outcome<ApplicationInfo[]>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;

    const uids = await this.readDirPath(
      `/group/${gid}/applications`,
      credential.value,
    );
    if (!uids.ok) return uids;

    const result: ApplicationInfo[] = [];
    for (const uid of uids.value) {
      const status = await this.getApplication(gid, uid);
      if (!status.ok) return status;
      result.push({ uid, status: status.value });
    }
    return ok(result);
  }

  async getApplication(gid: string, uid: string): Promise<Outcome<string>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.readTextPath(
      `/group/${gid}/applications/${uid}`,
      credential.value,
    );
  }

  async reviewApplication(
    gid: string,
    uid: string,
    status: 'approved' | 'rejected',
  ): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.writeTextPath(
      `/group/${gid}/applications/${uid}`,
      credential.value,
      status,
    );
  }

  async withdrawApplication(gid: string, uid: string): Promise<Outcome<void>> {
    const credential = this.requireSession();
    if (!credential.ok) return credential;
    return this.unlink(`/group/${gid}/applications/${uid}`, credential.value);
  }

  // ----- low-level gateway operations

  private async open(
    path: string,
    options: StoreOptions,
    credential: Credential | undefined,
  ): Promise<Outcome<string>> {
    const inner = unwrap(
      await this.gateway.call(
        { name: 'open', args: [target(path), options] },
        credential,
      ),
    );
    if (!inner.ok) return inner;
    return typeof inner.value === 'string'
      ? ok(inner.value)
      : fail('invalid open response');
  }

  private async read(fd: string): Promise<Outcome<string>> {
    const inner = unwrap(
      await this.gateway.call({
        name: 'read',
        args: [fd, { offset: 0, limit: 1 << 20 } satisfies ReadOptions],
      }),
    );
    if (!inner.ok) return inner;
    const text = decodeText(inner.value);
    return text === undefined ? fail('invalid read response') : ok(text);
  }

  private async write(fd: string, text: string): Promise<Outcome<void>> {
    const inner = unwrap(
      await this.gateway.call({
        name: 'write',
        args: [fd, encodeText(text), OVERWRITE],
      }),
    );
    return inner.ok ? ok(undefined) : inner;
  }

  private async writeAndRead(
    fd: string,
    text: string,
  ): Promise<Outcome<string>> {
    const written = await this.write(fd, text);
    if (!written.ok) return written;
    return this.read(fd);
  }

  private async readdir(
    fd: string,
    options: ReadDirOptions,
  ): Promise<Outcome<string[]>> {
    const inner = unwrap(
      await this.gateway.call({
        name: 'readdir',
        args: [fd, options],
      }),
    );
    if (!inner.ok) return inner;
    if (!Array.isArray(inner.value)) return fail('invalid readdir response');
    const names: string[] = [];
    for (const item of inner.value)
      if (typeof item === 'string') names.push(item);
    return ok(names);
  }

  private async closeFd(fd: string): Promise<Outcome<void>> {
    const inner = unwrap(
      await this.gateway.call({ name: 'close', args: [fd] }),
    );
    return inner.ok ? ok(undefined) : inner;
  }

  private async unlink(
    path: string,
    credential: Credential,
  ): Promise<Outcome<void>> {
    const inner = unwrap(
      await this.gateway.call(
        { name: 'unlink', args: [target(path)] },
        credential,
      ),
    );
    return inner.ok ? ok(undefined) : inner;
  }

  private async rmdir(
    path: string,
    credential: Credential,
  ): Promise<Outcome<void>> {
    const inner = unwrap(
      await this.gateway.call(
        { name: 'rmdir', args: [target(path)] },
        credential,
      ),
    );
    return inner.ok ? ok(undefined) : inner;
  }

  private async readTextPath(
    path: string,
    credential: Credential,
  ): Promise<Outcome<string>> {
    const fd = await this.open(path, OPEN_READ, credential);
    if (!fd.ok) return fd;
    const read = await this.read(fd.value);
    const closed = await this.closeFd(fd.value);
    if (!read.ok) return read;
    if (!closed.ok) return closed;
    return read;
  }

  private async readDirPath(
    path: string,
    credential: Credential,
    options: ReadDirOptions = READDIR_ALL,
  ): Promise<Outcome<string[]>> {
    const fd = await this.open(path, OPEN_READ, credential);
    if (!fd.ok) return fd;
    const listed = await this.readdir(fd.value, options);
    const closed = await this.closeFd(fd.value);
    if (!listed.ok) return listed;
    if (!closed.ok) return closed;
    return listed;
  }

  private async writeTextPath(
    path: string,
    credential: Credential,
    text: string,
  ): Promise<Outcome<void>> {
    const fd = await this.open(path, OPEN_WRITE, credential);
    if (!fd.ok) return fd;
    const written = await this.write(fd.value, text);
    const closed = await this.closeFd(fd.value);
    if (!written.ok) return written;
    if (!closed.ok) return closed;
    return ok(undefined);
  }

  private async writeAndReadText(
    path: string,
    credential: Credential,
    text: string,
  ): Promise<Outcome<string>> {
    const fd = await this.open(path, READWRITE, credential);
    if (!fd.ok) return fd;

    const read = await this.writeAndRead(fd.value, text);
    const closed = await this.closeFd(fd.value);
    if (!read.ok) return read;
    if (!closed.ok) return closed;
    return read;
  }

  private requireSession(): Outcome<Credential> {
    const credential = this.credential;
    if (credential === undefined || credential.uid === '')
      return fail('not logged in');
    return ok(credential);
  }
}

function unwrap(result: OuterResult): InnerResult {
  return result.ok ? result.value : result;
}

function isOuterResult(value: unknown): value is OuterResult {
  if (!isRecord(value) || typeof value['ok'] !== 'boolean') return false;
  if (!value['ok']) return typeof value['error'] === 'string';
  return isInnerResult(value['value']);
}

function isInnerResult(value: unknown): value is InnerResult {
  if (!isRecord(value) || typeof value['ok'] !== 'boolean') return false;
  if (!value['ok']) return typeof value['error'] === 'string';
  return true;
}

function isWatchEvent(value: unknown): value is WatchEvent {
  if (!isRecord(value)) return false;
  const kind = value['kind'];
  if (
    kind !== 'created' &&
    kind !== 'updated' &&
    kind !== 'deleted' &&
    kind !== 'renamed'
  )
    return false;
  if (typeof value['path'] !== 'string') return false;
  if (typeof value['at'] !== 'number') return false;
  if (typeof value['seq'] !== 'number') return false;
  const from = value['from'];
  return from === undefined || typeof from === 'string';
}

function isSegment(value: string): boolean {
  return /^[A-Za-z0-9_@.+:-]+$/.test(value);
}

const PERMISSIONS = new Set<string>([
  'group.read',
  'group.editName',
  'group.editGxid',
  'group.readSettings',
  'group.editSettings',
  'group.dissolve',
  'members.read',
  'members.manage',
  'members.write',
  'members.leave',
  'messages.read',
  'messages.write',
  'invites.manage',
  'applications.apply',
  'applications.read',
  'applications.manage',
  'owner.transfer',
  'roles.manage',
]);

export const ALL_PERMISSIONS = [...PERMISSIONS].sort();

function isPermission(value: string): boolean {
  return PERMISSIONS.has(value);
}
