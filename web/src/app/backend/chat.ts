import type {
  GatewayEndpoint,
  GatewayEvent,
  GatewayReply,
} from './gateway.js';
import type { StoreClient } from './store.js';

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

  async createGroup(name: string): Promise<GatewayReply> {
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
    const named = await this.#store.open(groupPath(gid, '/name'), true, true);
    if (!named.ok) return named;

    const nameFd = named.value;
    if (typeof nameFd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(nameFd, name, false);
    const closed = await this.#store.close(nameFd);
    if (!written.ok) return written;
    if (!closed.ok) return closed;
    return { ok: true, value: gid };
  }

  async joinGroup(gxid: string, code: string): Promise<GatewayReply> {
    const gidReply = await this.#store.readText(
      `/group/gidof/${encodeURIComponent(gxid)}`,
    );
    if (
      !gidReply.ok ||
      typeof gidReply.value !== 'string' ||
      gidReply.value === ''
    )
      return { ok: false, error: gidReply.error ?? '找不到该群聊' };

    const gid = gidReply.value;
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
    const members = await this.#store.readDirAll(
      groupPath(gid, '/members'),
    );
    const memberCount =
      members.ok && isStringArray(members.value) ? members.value.length : 0;
    const loaded = await this.loadMessages(gid);
    return {
      id: gid,
      name,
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
