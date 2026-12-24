import { Signal } from '@/core/index.js';
import { reportError } from '@/app/report-error.js';
import type {
  AuthService,
  AuthSession,
} from '@/app/backend/auth.js';
import type {
  BackendConversation,
  BackendMessage,
  ChatService,
  GroupDetailsLoad,
} from '@/app/backend/chat.js';
import type { GatewayReply } from '@/app/backend/gateway.js';
import type { GroupPermission } from '@shared/group-contract';
import type {
  GroupIdentifier,
  GroupVisibility,
} from '@/app/domain.js';

export interface Conversation {
  readonly id: string;
  readonly name: string;
  readonly gxid: string;
  readonly visibility: GroupVisibility;
  readonly initials: string;
  readonly memberCount: number;
  readonly preview: string;
  readonly time: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly author: string;
  readonly initials: string;
  readonly text: string;
  readonly mine: boolean;
  readonly time: string;
}

const INITIAL_CONVERSATIONS: readonly Conversation[] = [
  {
    id: 'design',
    name: 'XWechat 设计群',
    gxid: 'xwechat-design',
    visibility: 'public',
    initials: 'XW',
    memberCount: 6,
    preview: '收到，晚点一起过一遍窄屏效果。',
    time: '10:24',
  },
  {
    id: 'web',
    name: 'Web 重写小组',
    gxid: 'web-rewrite',
    visibility: 'private',
    initials: 'WR',
    memberCount: 4,
    preview: '好，记得不要引入前端框架。',
    time: '昨天',
  },
  {
    id: 'weekend',
    name: '周末爬山',
    gxid: 'weekend-hike',
    visibility: 'public',
    initials: '山',
    memberCount: 9,
    preview: '还没有消息',
    time: '周一',
  },
  {
    id: 'release',
    name: '发布协调',
    gxid: 'release-coord',
    visibility: 'private',
    initials: '发',
    memberCount: 3,
    preview: '我：收到，web/ 的改动我会单独确认。',
    time: '周一',
  },
  {
    id: 'tea',
    name: '下午茶拼单',
    gxid: 'tea-order',
    visibility: 'public',
    initials: '茶',
    memberCount: 7,
    preview: '楼下新开的店有人想试试吗？',
    time: '上周',
  },
];

const INITIAL_MESSAGES: Readonly<Record<string, readonly ChatMessage[]>> = {
  design: [
    { id: 'd1', author: '林一', initials: '林', text: '新的界面壳我看了，方向没问题。', mine: false, time: '09:42' },
    { id: 'd2', author: '我', initials: '我', text: '好，我今天先把侧栏和会话列表搭起来。', mine: true, time: '09:45' },
    { id: 'd3', author: '陈夏', initials: '陈', text: '空状态记得留一点呼吸感，别放太多元素。', mine: false, time: '10:12' },
    { id: 'd4', author: '林一', initials: '林', text: '收到，晚点一起过一遍窄屏效果。', mine: false, time: '10:24' },
  ],
  web: [
    { id: 'w1', author: '周远', initials: '周', text: '元件层保持现有的链式写法就够了。', mine: false, time: '昨天 16:08' },
    { id: 'w2', author: '我', initials: '我', text: '我把页面壳接上去，先跑通交互。', mine: true, time: '昨天 16:20' },
    { id: 'w3', author: '周远', initials: '周', text: '好，记得不要引入前端框架。', mine: false, time: '昨天 16:24' },
  ],
  weekend: [],
  release: [
    { id: 'r1', author: '苏禾', initials: '苏', text: '今晚的构建先别提交，等 UI 第一版完成。', mine: false, time: '周一 11:32' },
    { id: 'r2', author: '我', initials: '我', text: '收到，web/ 的改动我会单独确认。', mine: true, time: '周一 11:36' },
  ],
  tea: [
    { id: 't1', author: '余可', initials: '余', text: '楼下新开的店有人想试试吗？', mine: false, time: '上周 15:02' },
  ],
};

function initialsOf(name: string): string {
  return Array.from(name.trim())[0] ?? '#';
}

function messageTime(timestamp: number): string {
  if (timestamp <= 0) return '';
  const date = new Date(timestamp);
  const now = new Date();
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  )
    return `${String(date.getHours()).padStart(2, '0')}:${String(
      date.getMinutes(),
    ).padStart(2, '0')}`;
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export class ChatState {
  readonly conversations: Signal<readonly Conversation[]>;
  readonly activeId: Signal<string>;
  readonly messages: Signal<
    Readonly<Record<string, readonly ChatMessage[]>>
  >;
  readonly query = new Signal('');
  readonly auth: AuthService | undefined;
  readonly #chat: ChatService | undefined;
  readonly #authUnsubscribe: (() => void) | undefined;
  readonly #activeUnsubscribe: (() => void) | undefined;
  #sequence = 0;
  #generation = 0;
  #watchFd: string | undefined;
  #watchGid: string | undefined;
  #watchRequest = 0;

  constructor(auth?: AuthService, chat?: ChatService) {
    this.auth = auth;
    this.#chat = chat;
    const remote = auth !== undefined && chat !== undefined;
    this.conversations = new Signal<readonly Conversation[]>(
      remote ? [] : INITIAL_CONVERSATIONS,
    );
    this.activeId = new Signal(remote ? '' : 'design');
    this.messages = new Signal<
      Readonly<Record<string, readonly ChatMessage[]>>
    >(remote ? {} : INITIAL_MESSAGES);

    if (auth !== undefined && chat !== undefined) {
      this.#authUnsubscribe = auth.session.subscribe((session) => {
        this.handleSession(session);
      });
      this.#activeUnsubscribe = this.activeId.subscribe(() => {
        void this.syncWatch();
      });
    }
  }

  get activeConversation(): Conversation | undefined {
    return this.conversationById(this.activeId.value);
  }

  conversationById(id: string): Conversation | undefined {
    return this.conversations.value.find((item) => item.id === id);
  }

  get visibleConversations(): readonly Conversation[] {
    const query = this.query.value.trim().toLowerCase();
    if (query === '') return this.conversations.value;
    return this.conversations.value.filter((item) =>
      [item.name, item.gxid, item.preview].some((value) =>
        value.toLowerCase().includes(query),
      ),
    );
  }

  async initialize(): Promise<void> {
    if (this.auth !== undefined) await this.auth.initialize();
  }

  async refreshGroups(): Promise<GatewayReply> {
    if (this.#chat === undefined || this.auth === undefined)
      return { ok: false, error: '当前未连接后端' };
    await this.loadRemote();
    return { ok: true };
  }

  async createGroup(
    name: string,
    gxid: string,
    visibility: GroupVisibility,
  ): Promise<GatewayReply> {
    const chat = this.#chat;
    if (chat === undefined || this.auth === undefined)
      return { ok: false, error: '当前未连接后端' };

    const created = await chat.createGroup(name, gxid, visibility);
    if (!created.ok) return created;
    await this.loadRemote();
    if (typeof created.value === 'string' && created.value !== '')
      this.select(created.value);
    return created;
  }

  async joinPublicGroup(gxid: string): Promise<GatewayReply> {
    const chat = this.#chat;
    if (chat === undefined || this.auth === undefined)
      return { ok: false, error: '当前未连接后端' };

    const joined = await chat.joinPublicGroup(gxid);
    if (!joined.ok) return joined;
    await this.loadRemote();
    if (typeof joined.value === 'string' && joined.value !== '')
      this.select(joined.value);
    return joined;
  }

  async joinGroup(
    identifier: GroupIdentifier,
    code: string,
  ): Promise<GatewayReply> {
    const chat = this.#chat;
    if (chat === undefined || this.auth === undefined)
      return { ok: false, error: '当前未连接后端' };

    const joined = await chat.joinGroup(identifier, code);
    if (!joined.ok) return joined;
    await this.loadRemote();
    if (typeof joined.value === 'string' && joined.value !== '')
      this.select(joined.value);
    return joined;
  }

  async loadGroupDetails(gid: string): Promise<GroupDetailsLoad> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.loadGroupDetails(gid);
  }

  async updateGroupName(
    gid: string,
    name: string,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.updateGroupName(gid, name);
  }

  async updateGroupGxid(
    gid: string,
    gxid: string,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.updateGroupGxid(gid, gxid);
  }

  async updateGroupVisibility(
    gid: string,
    visibility: GroupVisibility,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.updateGroupVisibility(gid, visibility);
  }

  async setGroupSelfJoin(
    gid: string,
    enabled: boolean,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.setGroupSelfJoin(gid, enabled);
  }

  async setRolePermission(
    gid: string,
    role: string,
    permission: GroupPermission,
    enabled: boolean,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.setRolePermission(gid, role, permission, enabled);
  }

  async updateMemberRole(
    gid: string,
    uid: string,
    role: string,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.updateMemberRole(gid, uid, role);
  }

  async setRoleRank(
    gid: string,
    role: string,
    rank: number,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.setRoleRank(gid, role, rank);
  }

  async renameRole(
    gid: string,
    from: string,
    to: string,
  ): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.renameRole(gid, from, to);
  }

  async deleteRole(gid: string, role: string): Promise<GatewayReply> {
    if (this.#chat === undefined)
      return { ok: false, error: '当前未连接后端' };
    return this.#chat.deleteRole(gid, role);
  }

  dispose(): void {
    this.#authUnsubscribe?.();
    this.#activeUnsubscribe?.();
    this.#generation += 1;
    void this.stopWatch();
  }

  select(id: string): void {
    if (this.conversations.value.some((item) => item.id === id))
      this.activeId.value = id;
  }

  send(text: string): void {
    const content = text.trim();
    const conversation = this.activeConversation;
    if (content === '' || conversation === undefined) return;

    if (this.#chat === undefined || this.auth === undefined) {
      this.sendLocal(conversation, content);
      return;
    }
    void this.sendRemote(conversation.id, content);
  }

  private sendLocal(conversation: Conversation, content: string): void {
    this.#sequence += 1;
    const message: ChatMessage = {
      id: `m-${this.#sequence}`,
      author: '我',
      initials: '我',
      text: content,
      mine: true,
      time: this.now(),
    };
    const current = this.messages.value[conversation.id] ?? [];
    this.messages.value = {
      ...this.messages.value,
      [conversation.id]: [...current, message],
    };
    this.conversations.value = this.conversations.value.map((item) =>
      item.id === conversation.id
        ? { ...item, preview: `我：${content}`, time: message.time }
        : item,
    );
  }

  private async sendRemote(gid: string, content: string): Promise<void> {
    const chat = this.#chat;
    if (chat === undefined) return;
    const sent = await chat.sendMessage(gid, content);
    if (!sent.ok) {
      reportError('message-send', sent.error);
      return;
    }
    await this.refreshMessages(gid);
  }

  private handleSession(session: AuthSession | undefined): void {
    this.#generation += 1;
    if (session === undefined) {
      void this.stopWatch();
      this.conversations.value = [];
      this.messages.value = {};
      this.activeId.value = '';
      return;
    }
    void this.loadRemote();
  }

  private async loadRemote(): Promise<void> {
    const chat = this.#chat;
    const auth = this.auth;
    if (chat === undefined || auth === undefined) return;

    const session = auth.session.value;
    if (session === undefined) return;
    const generation = this.#generation;
    const loaded = await chat.loadConversations();
    if (generation !== this.#generation) return;
    if (auth.session.value === undefined) return;

    if (!loaded.ok) {
      reportError('conversation-load', loaded.error);
      this.conversations.value = [];
      this.messages.value = {};
      this.activeId.value = '';
      return;
    }

    const uid = session.uid;
    const conversations = loaded.conversations.map((group) =>
      this.mapConversation(group, uid),
    );
    const messages: Record<string, readonly ChatMessage[]> = {};
    for (const group of loaded.conversations)
      messages[group.id] = group.messages.map((message) =>
        this.mapMessage(message, uid),
      );

    this.messages.value = messages;
    this.conversations.value = conversations;
    const current = this.activeId.value;
    const active = conversations.some((item) => item.id === current)
      ? current
      : (conversations[0]?.id ?? '');
    if (this.activeId.value !== active) this.activeId.value = active;
    else await this.syncWatch();
  }

  private async refreshMessages(gid: string): Promise<void> {
    const chat = this.#chat;
    if (chat === undefined) return;
    const loaded = await chat.loadMessages(gid);
    if (!loaded.ok) {
      reportError('message-load', loaded.error);
      return;
    }

    const uid = this.auth?.session.value?.uid ?? '';
    const messages = loaded.messages.map((message) =>
      this.mapMessage(message, uid),
    );
    this.messages.value = { ...this.messages.value, [gid]: messages };
    const last = loaded.messages[loaded.messages.length - 1];
    this.updateConversationPreview(gid, last, uid);
  }

  private updateConversationPreview(
    gid: string,
    last: BackendMessage | undefined,
    uid: string,
  ): void {
    const preview =
      last === undefined
        ? '还没有消息'
        : `${last.sender === uid ? '我：' : ''}${last.text}`;
    const time = last === undefined ? '' : messageTime(last.createdAt);
    this.conversations.value = this.conversations.value.map((item) =>
      item.id === gid ? { ...item, preview, time } : item,
    );
  }

  private async syncWatch(): Promise<void> {
    const chat = this.#chat;
    const auth = this.auth;
    if (
      chat === undefined ||
      auth === undefined ||
      auth.session.value === undefined
    ) {
      await this.stopWatch();
      return;
    }

    const gid = this.activeId.value;
    if (gid === '') {
      await this.stopWatch();
      return;
    }
    if (this.#watchFd !== undefined && this.#watchGid === gid) return;

    await this.stopWatch();
    const request = ++this.#watchRequest;
    const watched = await chat.watchMessages(gid, () => {
      if (this.activeId.value === gid) void this.refreshMessages(gid);
    });
    if (!watched.ok || typeof watched.value !== 'string') return;
    if (request !== this.#watchRequest || this.activeId.value !== gid) {
      await chat.unwatch(watched.value);
      return;
    }
    this.#watchFd = watched.value;
    this.#watchGid = gid;
  }

  private async stopWatch(): Promise<void> {
    this.#watchRequest += 1;
    const fd = this.#watchFd;
    this.#watchFd = undefined;
    this.#watchGid = undefined;
    if (fd !== undefined && this.#chat !== undefined)
      await this.#chat.unwatch(fd);
  }

  private mapConversation(
    group: BackendConversation,
    uid: string,
  ): Conversation {
    const last = group.messages[group.messages.length - 1];
    return {
      id: group.id,
      name: group.name,
      gxid: group.gxid,
      visibility: group.visibility,
      initials: initialsOf(group.name),
      memberCount: group.memberCount,
      preview:
        last === undefined
          ? '还没有消息'
          : `${last.sender === uid ? '我：' : ''}${last.text}`,
      time: last === undefined ? '' : messageTime(last.createdAt),
    };
  }

  private mapMessage(
    message: BackendMessage,
    uid: string,
  ): ChatMessage {
    const mine = message.sender === uid;
    return {
      id: message.id,
      author: mine ? '我' : message.author,
      initials: mine ? '我' : message.initials,
      text: message.text,
      mine,
      time: messageTime(message.createdAt),
    };
  }

  private now(): string {
    const date = new Date();
    return `${String(date.getHours()).padStart(2, '0')}:${String(
      date.getMinutes(),
    ).padStart(2, '0')}`;
  }
}
