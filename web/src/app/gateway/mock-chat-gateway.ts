import type {
  AuthSession,
  AuthState,
  ChatMessage,
  ConnectionState,
  ConversationSummary,
  GroupApplication,
  GroupInvite,
  GroupMember,
  GroupPermission,
  GroupRoleBindings,
  GroupRoleDefinition,
  GroupRolesSettings,
  GroupSettings,
  LoginInput,
  MessagePage,
  RegisterInput,
} from '@/app/model/index.js';
import { GROUP_PERMISSIONS } from '@/app/model/index.js';
import type { ChatGateway, GatewayEvent, SendMessageInput } from './chat-gateway.js';

const ALL_PERMISSIONS: readonly GroupPermission[] = GROUP_PERMISSIONS.map((item) => item.key);
const GUEST: AuthSession = { userId: 'guest', kind: 'guest', displayName: '游客', initials: '游' };

function userSession(name: string, email: string): AuthSession {
  const fallback = email.split('@')[0] ?? '我';
  const displayName = name.trim() === '' ? fallback : name.trim();
  return { userId: 'me', kind: 'user', displayName, initials: displayName.slice(0, 1) };
}

function role(rank: number, permissions: readonly GroupPermission[]): GroupRoleDefinition {
  return { rank, permissions: [...permissions] };
}

function defaultRoles(): GroupRolesSettings {
  return {
    roles: {
      owner: role(1000, ALL_PERMISSIONS),
      admin: role(100, [
        'group.read', 'group.editName', 'group.editGxid', 'group.readSettings',
        'group.editSettings', 'members.read', 'members.manage', 'members.write',
        'members.leave', 'messages.read', 'messages.write', 'invites.manage',
        'applications.read', 'applications.manage',
      ]),
      member: role(10, [
        'group.read', 'group.readSettings', 'members.read',
        'members.leave', 'messages.read', 'messages.write',
      ]),
      visitor: role(0, ['group.read', 'members.read']),
    },
    memberRole: 'member',
    nonMemberRole: 'visitor',
    formerOwnerRole: 'admin',
  };
}

function cloneRoles(value: GroupRolesSettings): GroupRolesSettings {
  const roles: Record<string, GroupRoleDefinition> = {};
  for (const [name, item] of Object.entries(value.roles)) {
    roles[name] = role(item.rank, item.permissions);
  }
  return { roles, memberRole: value.memberRole, nonMemberRole: value.nonMemberRole, formerOwnerRole: value.formerOwnerRole };
}

export interface MockOptions {
  readonly seed?: {
    readonly conversations: readonly ConversationSummary[];
    readonly messages: Readonly<Record<string, readonly ChatMessage[]>>;
  };
  readonly listError?: string;
  readonly messagesError?: string;
  readonly sendError?: string;
  readonly connectError?: string;
}

function defaultSeed(): NonNullable<MockOptions['seed']> {
  const conversations: ConversationSummary[] = [
    { id: 'design', name: 'XWechat 设计群', initials: 'XW', memberCount: 6, unreadCount: 0, preview: '收到，晚点一起过一遍窄屏效果。', time: '10:24' },
    { id: 'web', name: 'Web 重写小组', initials: 'WR', memberCount: 4, unreadCount: 2, preview: '好，记得不要引入前端框架。', time: '昨天' },
    { id: 'weekend', name: '周末爬山', initials: '山', memberCount: 9, unreadCount: 0, preview: '还没有消息', time: '周一' },
    { id: 'release', name: '发布协调', initials: '发', memberCount: 3, unreadCount: 1, preview: '我：收到，web/ 的改动我会单独确认。', time: '周一' },
    { id: 'tea', name: '下午茶拼单', initials: '茶', memberCount: 7, unreadCount: 0, preview: '楼下新开的店有人想试试吗？', time: '上周' },
  ];
  const message = (conversationId: string, id: string, authorName: string, initials: string, text: string, time: string, mine = false): ChatMessage => ({
    id, conversationId, authorId: mine ? 'me' : authorName, authorName: mine ? '我' : authorName,
    initials: mine ? '我' : initials, text, time, mine, status: 'sent',
  });
  return {
    conversations,
    messages: {
      design: [
        message('design', 'd1', '林一', '林', '新的界面壳我看了，方向没问题。', '09:42'),
        message('design', 'd2', '我', '我', '好，我今天先把会话栏和聊天区搭起来。', '09:45', true),
        message('design', 'd3', '陈夏', '陈', '空状态记得留一点呼吸感，别放太多元素。', '10:12'),
        message('design', 'd4', '林一', '林', '收到，晚点一起过一遍窄屏效果。', '10:24'),
      ],
      web: [
        message('web', 'w1', '周远', '周', '元件层保持现在的 builder 写法就够了。', '昨天 16:08'),
        message('web', 'w2', '我', '我', '我把页面壳也接上去，先跑通交互。', '昨天 16:20', true),
        message('web', 'w3', '周远', '周', '好，记得不要引入前端框架。', '昨天 16:24'),
      ],
      weekend: [],
      release: [
        message('release', 'r1', '苏禾', '苏', '今晚的构建先别提交，等 UI 第一版合并。', '周一 11:32'),
        message('release', 'r2', '我', '我', '收到，web/ 的改动我会单独确认。', '周一 11:36', true),
      ],
      tea: [message('tea', 't1', '余可', '余', '楼下新开的店有人想试试吗？', '上周 15:02')],
    },
  };
}

export class MockChatGateway implements ChatGateway {
  readonly #seed: NonNullable<MockOptions['seed']>;
  readonly #listError: string | undefined;
  readonly #messagesError: string | undefined;
  readonly #sendError: string | undefined;
  readonly #connectError: string | undefined;
  readonly #listeners = new Set<(event: GatewayEvent) => void>();
  #auth: AuthState = { status: 'guest', session: GUEST, error: null };
  #connection: ConnectionState = { status: 'online', detail: null };
  #conversations: ConversationSummary[];
  readonly #messages = new Map<string, ChatMessage[]>();
  readonly #settings = new Map<string, GroupSettings>();
  readonly #roles = new Map<string, GroupRolesSettings>();
  readonly #members = new Map<string, GroupMember[]>();
  readonly #invites = new Map<string, GroupInvite[]>();
  readonly #applications = new Map<string, GroupApplication[]>();
  #sequence = 0;
  #groupSequence = 0;
  #disposed = false;

  constructor(options: MockOptions = {}) {
    this.#seed = options.seed ?? defaultSeed();
    this.#listError = options.listError;
    this.#messagesError = options.messagesError;
    this.#sendError = options.sendError;
    this.#connectError = options.connectError;
    this.#conversations = [...this.#seed.conversations];
    for (const conversation of this.#conversations) {
      this.#messages.set(conversation.id, [...(this.#seed.messages[conversation.id] ?? [])]);
      this.#settings.set(conversation.id, { name: conversation.name, gxid: '', visibility: 'private' });
      this.#roles.set(conversation.id, defaultRoles());
      this.#members.set(conversation.id, this.buildMembers(conversation));
      this.#invites.set(conversation.id, this.buildInvites(conversation));
      this.#applications.set(conversation.id, this.buildApplications(conversation));
    }
  }

  async start(): Promise<void> { await this.connect(); }
  async connect(): Promise<void> {
    if (this.#connectError !== undefined) {
      this.#setConnection({ status: 'offline', detail: this.#connectError });
      throw new Error(this.#connectError);
    }
    this.#setConnection({ status: 'connecting', detail: null });
    await Promise.resolve();
    this.#setConnection({ status: 'online', detail: null });
  }
  disconnect(): void { this.#setConnection({ status: 'offline', detail: null }); }
  getAuthState(): AuthState { return this.#auth; }
  async enterGuest(): Promise<AuthState> { this.#setAuth({ status: 'guest', session: GUEST, error: null }); return this.#auth; }
  async login(input: LoginInput): Promise<AuthState> {
    this.#setAuth({ status: 'signing-in', session: null, error: null });
    await Promise.resolve();
    this.#setAuth({ status: 'signed-in', session: userSession('', input.email), error: null });
    return this.#auth;
  }
  async register(input: RegisterInput): Promise<AuthState> {
    this.#setAuth({ status: 'registering', session: null, error: null });
    await Promise.resolve();
    this.#setAuth({ status: 'signed-in', session: userSession(input.displayName, input.email), error: null });
    return this.#auth;
  }
  async logout(): Promise<void> { this.#setAuth({ status: 'signed-out', session: null, error: null }); }
  getConnectionState(): ConnectionState { return this.#connection; }

  async listConversations(): Promise<readonly ConversationSummary[]> {
    if (this.#listError !== undefined) throw new Error(this.#listError);
    await Promise.resolve();
    return [...this.#conversations];
  }
  async loadMessages(conversationId: string): Promise<MessagePage> {
    if (this.#messagesError !== undefined) throw new Error(this.#messagesError);
    await Promise.resolve();
    return { messages: [...(this.#messages.get(conversationId) ?? [])], nextCursor: null, hasMore: false };
  }
  async sendMessage(input: SendMessageInput): Promise<ChatMessage> {
    if (this.#auth.status !== 'signed-in') throw new Error('登录后才能发送消息。');
    if (this.#sendError !== undefined) throw new Error(this.#sendError);
    await Promise.resolve();
    this.#sequence += 1;
    const message: ChatMessage = {
      id: `m-${this.#sequence}`, conversationId: input.conversationId, authorId: 'me',
      authorName: '我', initials: '我', text: input.text, time: this.now(), mine: true,
      status: 'sent', clientId: input.clientId,
    };
    this.#messages.set(input.conversationId, [...(this.#messages.get(input.conversationId) ?? []), message]);
    this.updateConversation(input.conversationId, { preview: `我：${input.text}`, time: message.time, unreadCount: 0 });
    this.emit({ type: 'message', message });
    return message;
  }
  async markRead(conversationId: string): Promise<void> { this.updateConversation(conversationId, { unreadCount: 0 }); }
  async createGroup(name: string): Promise<ConversationSummary> {
    if (this.#auth.status !== 'signed-in') throw new Error('登录后才能创建群聊。');
    await Promise.resolve();
    this.#groupSequence += 1;
    const group: ConversationSummary = { id: `group-${this.#groupSequence}`, name: name.trim() || '未命名群聊', initials: '新', memberCount: 1, unreadCount: 0, preview: '还没有消息', time: this.now() };
    this.#conversations = [group, ...this.#conversations];
    this.#messages.set(group.id, []);
    this.#settings.set(group.id, { name: group.name, gxid: '', visibility: 'private' });
    this.#roles.set(group.id, defaultRoles());
    this.#members.set(group.id, [{ userId: 'me', displayName: '我', initials: '我', role: 'owner' }]);
    this.#invites.set(group.id, []);
    this.#applications.set(group.id, []);
    this.emit({ type: 'conversation', conversation: group });
    return group;
  }

  async loadGroupSettings(id: string): Promise<GroupSettings> { return { ...(this.#settings.get(id) ?? { name: '', gxid: '', visibility: 'private' }) }; }
  async saveGroupSettings(id: string, settings: GroupSettings): Promise<GroupSettings> {
    if (this.#auth.status !== 'signed-in') throw new Error('登录后才能修改群设置。');
    const name = settings.name.trim();
    if (name === '') throw new Error('群名称不能为空。');
    const next = { ...settings, name };
    this.#settings.set(id, next);
    this.updateConversation(id, { name: next.name, initials: next.name.slice(0, 2) });
    return next;
  }

  async loadGroupRoles(id: string): Promise<GroupRolesSettings> { return cloneRoles(this.#roles.get(id) ?? defaultRoles()); }
  async saveGroupRoles(id: string, settings: GroupRolesSettings): Promise<GroupRolesSettings> {
    if (this.#auth.status !== 'signed-in') throw new Error('登录后才能修改角色。');
    this.#roles.set(id, cloneRoles(settings));
    return cloneRoles(settings);
  }
  async createGroupRole(id: string, name: string, rank: number): Promise<GroupRolesSettings> {
    const current = this.#roles.get(id) ?? defaultRoles();
    if (name.trim() === '' || name === 'owner' || current.roles[name] !== undefined) throw new Error('角色名称无效。');
    if (!Number.isInteger(rank) || rank < 0 || rank >= 1000) throw new Error('角色等级需要是 0–999 的整数。');
    if (Object.values(current.roles).some((item) => item.rank === rank)) throw new Error('角色等级不能重复。');
    const next: GroupRolesSettings = { ...current, roles: { ...current.roles, [name]: role(rank, []) } };
    this.#roles.set(id, cloneRoles(next));
    return cloneRoles(next);
  }
  async deleteGroupRole(id: string, name: string): Promise<GroupRolesSettings> {
    const current = this.#roles.get(id) ?? defaultRoles();
    if (name === 'owner') throw new Error('不能删除群主角色。');
    if ((this.#members.get(id) ?? []).some((member) => member.role === name)) throw new Error('角色正在被成员使用，不能删除。');
    if (current.memberRole === name || current.nonMemberRole === name || current.formerOwnerRole === name) throw new Error('角色正在作为默认角色使用，不能删除。');
    const roles = { ...current.roles };
    delete roles[name];
    const next: GroupRolesSettings = { ...current, roles };
    this.#roles.set(id, cloneRoles(next));
    return cloneRoles(next);
  }
  async updateGroupRoleBindings(id: string, bindings: GroupRoleBindings): Promise<GroupRolesSettings> {
    const current = this.#roles.get(id) ?? defaultRoles();
    const next: GroupRolesSettings = { ...current, ...bindings };
    this.#roles.set(id, cloneRoles(next));
    return cloneRoles(next);
  }

  async loadGroupMembers(id: string): Promise<readonly GroupMember[]> { return [...(this.#members.get(id) ?? [])]; }
  async updateMemberRole(id: string, userId: string, roleName: string): Promise<GroupMember> {
    const members = this.#members.get(id) ?? [];
    const target = members.find((member) => member.userId === userId);
    if (target === undefined) throw new Error('成员不存在。');
    if (target.role === 'owner' || roleName === 'owner') throw new Error('不能修改群主角色。');
    const current = this.#roles.get(id) ?? defaultRoles();
    if (current.roles[roleName] === undefined) throw new Error('角色不存在。');
    if (roleName === current.nonMemberRole) throw new Error('不能分配访客角色。');
    const next = { ...target, role: roleName };
    this.#members.set(id, members.map((member) => member.userId === userId ? next : member));
    return next;
  }

  async loadGroupInvites(id: string): Promise<readonly GroupInvite[]> { return [...(this.#invites.get(id) ?? [])]; }
  async loadGroupApplications(id: string): Promise<readonly GroupApplication[]> { return [...(this.#applications.get(id) ?? [])]; }

  subscribe(listener: (event: GatewayEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  dispose(): void { this.#disposed = true; this.#listeners.clear(); }

  private buildMembers(conversation: ConversationSummary): GroupMember[] {
    const names = ['我', '林一', '陈夏', '周远', '苏禾', '余可', '顾言', '沈知', '唐宁'];
    return Array.from({ length: Math.max(1, conversation.memberCount) }, (_, index) => {
      const name = names[index] ?? `成员 ${index + 1}`;
      return { userId: index === 0 ? 'me' : `member-${index + 1}`, displayName: name, initials: name.slice(0, 1), role: index === 0 ? 'owner' : index === 1 || index === 4 ? 'admin' : 'member' };
    });
  }
  private buildInvites(conversation: ConversationSummary): GroupInvite[] {
    const prefix = conversation.id.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
    return [
      { id: `${conversation.id}-i1`, code: `${prefix}-7K2Q`, createdAt: '今天 08:10', expiresAt: '12月20日 10:00', createdBy: '林一' },
      { id: `${conversation.id}-i2`, code: `${prefix}-9M4P`, createdAt: '昨天 18:20', expiresAt: '12月18日 18:00', createdBy: '陈夏' },
    ];
  }
  private buildApplications(conversation: ConversationSummary): GroupApplication[] {
    return [
      { id: `${conversation.id}-a1`, userId: 'applicant-1', displayName: '顾言', initials: '顾', message: '想参与前端界面设计。', createdAt: '今天 09:12' },
      { id: `${conversation.id}-a2`, userId: 'applicant-2', displayName: '沈知', initials: '沈', message: '朋友推荐，想加入这个群。', createdAt: '今天 08:40' },
      { id: `${conversation.id}-a3`, userId: 'applicant-3', displayName: '唐宁', initials: '唐', message: '对 Web 客户端很感兴趣。', createdAt: '昨天 18:26' },
    ];
  }
  private now(): string { const date = new Date(); return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`; }
  #setAuth(state: AuthState): void { this.#auth = state; this.emit({ type: 'auth', state }); }
  #setConnection(state: ConnectionState): void { this.#connection = state; this.emit({ type: 'connection', state }); }
  private updateConversation(id: string, patch: Partial<ConversationSummary>): void {
    const current = this.#conversations.find((item) => item.id === id);
    if (current === undefined) return;
    const next = { ...current, ...patch };
    this.#conversations = this.#conversations.map((item) => item.id === id ? next : item);
    this.emit({ type: 'conversation', conversation: next });
  }
  private emit(event: GatewayEvent): void { if (this.#disposed) return; for (const listener of [...this.#listeners]) listener(event); }
}
