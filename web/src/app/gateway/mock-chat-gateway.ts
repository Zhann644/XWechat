import type {
  AuthSession,
  AuthState,
  ChatMessage,
  ConnectionState,
  ConversationSummary,
  CreateGroupInput,
  GroupRolesSettings,
  GroupRoleDefinition,
  GroupPermission,
  GroupSettings,
  LoginInput,
  MessagePage,
  RegisterInput,
  SendMessageInput,
  GroupApplication,
  GroupInvite,
  GroupMember,
  GroupRoleBindings,
} from '../model/index.js';
import { GROUP_PERMISSIONS } from '../model/index.js';
import {
  createGroupSummary,
  createMockSeed,
  createOutgoingMessage,
  type MockSeed,
} from '../mock.js';
import type {
  ChatGateway,
  ChatGatewayOptions,
  GatewayEvent,
} from './chat-gateway.js';

const GUEST_SESSION: AuthSession = {
  userId: 'guest',
  kind: 'guest',
  displayName: '游客',
  initials: '游',
};

function userSession(name: string, email: string): AuthSession {
  const fallback = email.split('@')[0] ?? '我';
  const displayName = name.trim() === '' ? fallback : name.trim();
  return {
    userId: 'me',
    kind: 'user',
    displayName,
    initials: displayName.slice(0, 1),
  };
}

function defaultGroupSettings(
  conversation: ConversationSummary,
): GroupSettings {
  return {
    name: conversation.name,
    visibility: 'private',
    gxid: '',
  };
}

function groupInitials(name: string): string {
  const trimmed = name.trim();
  return trimmed === '' ? '群' : trimmed.slice(0, 2);
}

const ALL_GROUP_PERMISSIONS: readonly GroupPermission[] =
  GROUP_PERMISSIONS.map((permission) => permission.key);

function roleDefinition(
  rank: number,
  permissions: readonly GroupPermission[],
): GroupRoleDefinition {
  return { rank, permissions: [...permissions] };
}

function defaultGroupRoles(): GroupRolesSettings {
  return {
    roles: {
      owner: roleDefinition(1000, ALL_GROUP_PERMISSIONS),
      admin: roleDefinition(100, [
        'group.read',
        'group.editName',
        'group.editGxid',
        'group.readSettings',
        'group.editSettings',
        'members.read',
        'members.manage',
        'members.write',
        'members.leave',
        'messages.read',
        'messages.write',
        'invites.manage',
        'applications.read',
        'applications.manage',
      ]),
      member: roleDefinition(10, [
        'group.read',
        'group.readSettings',
        'members.read',
        'members.leave',
        'messages.read',
        'messages.write',
      ]),
      visitor: roleDefinition(0, ['group.read', 'members.read']),
    },
    memberRole: 'member',
    nonMemberRole: 'visitor',
    formerOwnerRole: 'admin',
  };
}

const MEMBER_NAMES = [
  '我',
  '林一',
  '陈夏',
  '周远',
  '苏禾',
  '余可',
  '顾言',
  '沈知',
  '唐宁',
];

function buildGroupMembers(
  conversation: ConversationSummary,
): GroupMember[] {
  const count = Math.max(1, conversation.memberCount);
  return Array.from({ length: count }, (_, index) => {
    const displayName =
      MEMBER_NAMES[index] ?? `成员 ${index + 1}`;
    return {
      userId: index === 0 ? 'me' : `member-${index + 1}`,
      displayName,
      initials: displayName.slice(0, 1),
      role:
        index === 0
          ? 'owner'
          : index === 1 || index === 4
            ? 'admin'
            : 'member',
    };
  });
}

function buildGroupInvites(
  conversation: ConversationSummary,
): GroupInvite[] {
  const prefix = conversation.id
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 6)
    .toUpperCase();
  return [
    {
      id: `${conversation.id}-invite-1`,
      code: `${prefix}-7K2Q`,
      expiresAt: '2026-12-20 10:00',
      createdBy: '林一',
    },
    {
      id: `${conversation.id}-invite-2`,
      code: `${prefix}-9M4P`,
      expiresAt: '2026-12-18 18:00',
      createdBy: '陈夏',
    },
  ];
}

function buildGroupApplications(
  conversation: ConversationSummary,
): GroupApplication[] {
  return [
    {
      id: `${conversation.id}-application-1`,
      userId: `${conversation.id}-applicant-1`,
      displayName: '顾言',
      initials: '顾',
      message: '想参与前端界面设计。',
      createdAt: '今天 09:12',
    },
    {
      id: `${conversation.id}-application-2`,
      userId: `${conversation.id}-applicant-2`,
      displayName: '沈知',
      initials: '沈',
      message: '朋友推荐，想加入这个群。',
      createdAt: '今天 08:40',
    },
    {
      id: `${conversation.id}-application-3`,
      userId: `${conversation.id}-applicant-3`,
      displayName: '唐宁',
      initials: '唐',
      message: '对 Web 客户端很感兴趣。',
      createdAt: '昨天 18:26',
    },
  ];
}

function cloneGroupRoles(settings: GroupRolesSettings): GroupRolesSettings {
  const roles: Record<string, GroupRoleDefinition> = {};
  for (const [name, role] of Object.entries(settings.roles)) {
    roles[name] = roleDefinition(role.rank, role.permissions);
  }
  return {
    roles,
    memberRole: settings.memberRole,
    nonMemberRole: settings.nonMemberRole,
    formerOwnerRole: settings.formerOwnerRole,
  };
}

export interface MockChatGatewayOptions extends ChatGatewayOptions {
  readonly seed?: MockSeed;
  /** 让列表加载失败，用于 UI error 状态。 */
  readonly listError?: string;
  /** 让消息加载失败，用于聊天区 error 状态。 */
  readonly messagesError?: string;
  /** 让发送失败，用于 failed 消息状态。 */
  readonly sendError?: string;
  /** 让 connect 失败，用于重连/离线状态。 */
  readonly connectError?: string;
  /** 让登录失败，用于账号错误态。 */
  readonly loginError?: string;
  /** 让注册失败，用于账号错误态。 */
  readonly registerError?: string;
}

function authState(
  status: AuthState['status'],
  session: AuthSession | null,
  error: string | null = null,
): AuthState {
  return { status, session, error };
}

const DEFAULT_AUTH = authState('guest', GUEST_SESSION);
const DEFAULT_CONNECTION: ConnectionState = {
  status: 'online',
  detail: null,
};

/** 纯内存的 ChatGateway 实现；没有网络、没有真实 backend。 */
export class MockChatGateway implements ChatGateway {
  readonly #seed: MockSeed;
  readonly #listError: string | undefined;
  readonly #messagesError: string | undefined;
  readonly #sendError: string | undefined;
  readonly #connectError: string | undefined;
  readonly #loginError: string | undefined;
  readonly #registerError: string | undefined;
  readonly #listeners = new Set<(event: GatewayEvent) => void>();

  #auth: AuthState;
  #connection: ConnectionState;
  #conversations: ConversationSummary[];
  #messages = new Map<string, ChatMessage[]>();
  #groupSettings = new Map<string, GroupSettings>();
  #groupRoles = new Map<string, GroupRolesSettings>();
  #groupMembers = new Map<string, GroupMember[]>();
  #groupInvites = new Map<string, GroupInvite[]>();
  #groupApplications = new Map<string, GroupApplication[]>();
  #messageSequence = 0;
  #groupSequence = 0;
  #disposed = false;

  constructor(options: MockChatGatewayOptions = {}) {
    this.#seed = options.seed ?? createMockSeed();
    this.#auth = options.auth ?? DEFAULT_AUTH;
    this.#connection = options.connection ?? DEFAULT_CONNECTION;
    this.#listError = options.listError;
    this.#messagesError = options.messagesError;
    this.#sendError = options.sendError;
    this.#connectError = options.connectError;
    this.#loginError = options.loginError;
    this.#registerError = options.registerError;
    this.#conversations = [...this.#seed.conversations];
    for (const conversation of this.#conversations) {
      this.#groupSettings.set(
        conversation.id,
        defaultGroupSettings(conversation),
      );
      this.#groupRoles.set(conversation.id, defaultGroupRoles());
      this.#groupMembers.set(
        conversation.id,
        buildGroupMembers(conversation),
      );
      this.#groupInvites.set(
        conversation.id,
        buildGroupInvites(conversation),
      );
      this.#groupApplications.set(
        conversation.id,
        buildGroupApplications(conversation),
      );
    }
    for (const [id, messages] of Object.entries(
      this.#seed.messagesByConversation,
    )) {
      this.#messages.set(id, [...messages]);
    }
  }

  async start(): Promise<void> {
    await this.connect();
  }

  async connect(): Promise<void> {
    if (this.#connectError !== undefined) {
      this.#setConnection({
        status: 'offline',
        detail: this.#connectError,
      });
      throw new Error(this.#connectError);
    }
    this.#setConnection({ status: 'connecting', detail: null });
    await Promise.resolve();
    this.#setConnection({ status: 'online', detail: null });
  }

  disconnect(): void {
    this.#setConnection({ status: 'offline', detail: null });
  }

  getAuthState(): AuthState {
    return this.#auth;
  }

  async enterGuest(): Promise<AuthState> {
    this.#setAuth(authState('guest', GUEST_SESSION));
    return this.#auth;
  }

  async login(input: LoginInput): Promise<AuthState> {
    this.#setAuth(authState('signing-in', null));
    await Promise.resolve();
    if (this.#loginError !== undefined) {
      this.#setAuth(authState('error', null, this.#loginError));
      throw new Error(this.#loginError);
    }
    this.#setAuth(
      authState('signed-in', userSession('', input.email)),
    );
    return this.#auth;
  }

  async register(input: RegisterInput): Promise<AuthState> {
    this.#setAuth(authState('registering', null));
    await Promise.resolve();
    if (this.#registerError !== undefined) {
      this.#setAuth(authState('error', null, this.#registerError));
      throw new Error(this.#registerError);
    }
    this.#setAuth(
      authState(
        'signed-in',
        userSession(input.displayName, input.email),
      ),
    );
    return this.#auth;
  }

  async logout(): Promise<void> {
    this.#setAuth(authState('signed-out', null));
  }

  getConnectionState(): ConnectionState {
    return this.#connection;
  }

  async listConversations(): Promise<readonly ConversationSummary[]> {
    if (this.#listError !== undefined) {
      throw new Error(this.#listError);
    }
    await Promise.resolve();
    return [...this.#conversations];
  }

  async loadMessages(
    conversationId: string,
    _cursor?: string,
  ): Promise<MessagePage> {
    if (this.#messagesError !== undefined) {
      throw new Error(this.#messagesError);
    }
    await Promise.resolve();
    return {
      messages: [...(this.#messages.get(conversationId) ?? [])],
      nextCursor: null,
      hasMore: false,
    };
  }

  async sendMessage(input: SendMessageInput): Promise<ChatMessage> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能发送消息。');
    }
    if (this.#sendError !== undefined) {
      throw new Error(this.#sendError);
    }
    await Promise.resolve();

    this.#messageSequence += 1;
    const outgoing: ChatMessage = {
      ...createOutgoingMessage(
        input.conversationId,
        input.text,
        this.#messageSequence,
      ),
      clientId: input.clientId,
    };
    const existing = this.#messages.get(input.conversationId) ?? [];
    this.#messages.set(input.conversationId, [...existing, outgoing]);
    this.#updateConversation(input.conversationId, {
      preview: `我：${outgoing.text}`,
      time: outgoing.time,
      unreadCount: 0,
    });
    this.emit({ type: 'message', message: outgoing });
    return outgoing;
  }

  async markRead(conversationId: string, _upToSeq: number): Promise<void> {
    this.#updateConversation(conversationId, { unreadCount: 0 });
  }

  async createGroup(input: CreateGroupInput): Promise<ConversationSummary> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能创建群聊。');
    }
    await Promise.resolve();

    this.#groupSequence += 1;
    const group = createGroupSummary(this.#groupSequence);
    const summary: ConversationSummary = {
      ...group,
      name: input.name.trim() === '' ? group.name : input.name.trim(),
    };
    this.#conversations = [summary, ...this.#conversations];
    this.#messages.set(summary.id, []);
    this.#groupSettings.set(
      summary.id,
      defaultGroupSettings(summary),
    );
    this.#groupRoles.set(summary.id, defaultGroupRoles());
    this.#groupMembers.set(
      summary.id,
      buildGroupMembers(summary),
    );
    this.#groupInvites.set(
      summary.id,
      buildGroupInvites(summary),
    );
    this.#groupApplications.set(
      summary.id,
      buildGroupApplications(summary),
    );
    this.emit({ type: 'conversation', conversation: summary });
    return summary;
  }

  async loadGroupSettings(
    conversationId: string,
  ): Promise<GroupSettings> {
    await Promise.resolve();
    const existing = this.#groupSettings.get(conversationId);
    if (existing !== undefined) {
      return existing;
    }
    const conversation = this.#conversations.find(
      (item) => item.id === conversationId,
    );
    if (conversation === undefined) {
      throw new Error('群聊不存在。');
    }
    const settings = defaultGroupSettings(conversation);
    this.#groupSettings.set(conversationId, settings);
    return settings;
  }

  async updateGroupSettings(
    conversationId: string,
    settings: GroupSettings,
  ): Promise<GroupSettings> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能修改群设置。');
    }
    const conversation = this.#conversations.find(
      (item) => item.id === conversationId,
    );
    if (conversation === undefined) {
      throw new Error('群聊不存在。');
    }
    const name = settings.name.trim();
    if (name === '') {
      throw new Error('群名称不能为空。');
    }
    const gxid = settings.gxid.trim();
    if (gxid !== '' && gxid.length < 11) {
      throw new Error('群号至少需要 11 个字符。');
    }
    await Promise.resolve();

    const next: GroupSettings = { ...settings, name, gxid };
    this.#groupSettings.set(conversationId, next);
    this.#updateConversation(conversationId, {
      name: next.name,
      initials: groupInitials(next.name),
    });
    return next;
  }

  async loadGroupRoles(
    conversationId: string,
  ): Promise<GroupRolesSettings> {
    await Promise.resolve();
    const existing = this.#groupRoles.get(conversationId);
    if (existing !== undefined) {
      return cloneGroupRoles(existing);
    }
    if (!this.#conversations.some((item) => item.id === conversationId)) {
      throw new Error('群聊不存在。');
    }
    const settings = defaultGroupRoles();
    this.#groupRoles.set(conversationId, settings);
    return cloneGroupRoles(settings);
  }

  async updateGroupRoles(
    conversationId: string,
    settings: GroupRolesSettings,
  ): Promise<GroupRolesSettings> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能修改角色权限。');
    }
    if (!this.#conversations.some((item) => item.id === conversationId)) {
      throw new Error('群聊不存在。');
    }

    const defaults = defaultGroupRoles();
    const roles: Record<string, GroupRoleDefinition> = {};
    const ranks = new Set<number>();
    for (const [name, role] of Object.entries(settings.roles)) {
      if (name === 'owner') continue;
      if (name.trim() === '') {
        throw new Error('角色名称不能为空。');
      }
      if (
        !Number.isInteger(role.rank) ||
        role.rank < 0 ||
        role.rank >= 1000
      ) {
        throw new Error('角色等级需要是 0–999 的整数。');
      }
      if (ranks.has(role.rank)) {
        throw new Error('角色等级不能重复。');
      }
      ranks.add(role.rank);
      const allowed = new Set(ALL_GROUP_PERMISSIONS);
      if (
        !role.permissions.every((permission) => allowed.has(permission))
      ) {
        throw new Error('存在无效的权限项。');
      }
      roles[name] = roleDefinition(
        role.rank,
        [...new Set(role.permissions)],
      );
    }

    const ownerRole = defaults.roles['owner'];
    if (ownerRole !== undefined) {
      roles['owner'] = ownerRole;
    }
    for (const name of ['admin', 'member', 'visitor']) {
      const preset = defaults.roles[name];
      if (preset !== undefined && roles[name] === undefined) {
        roles[name] = preset;
      }
    }

    const memberRole =
      settings.memberRole !== 'owner' &&
      settings.memberRole !== 'visitor' &&
      roles[settings.memberRole] !== undefined
        ? settings.memberRole
        : 'member';
    const nonMemberRole =
      settings.nonMemberRole !== 'owner' &&
      settings.nonMemberRole !== memberRole &&
      roles[settings.nonMemberRole] !== undefined
        ? settings.nonMemberRole
        : 'visitor';
    const formerOwnerRole =
      settings.formerOwnerRole !== 'owner' &&
      settings.formerOwnerRole !== nonMemberRole &&
      roles[settings.formerOwnerRole] !== undefined
        ? settings.formerOwnerRole
        : 'admin';

    const next: GroupRolesSettings = {
      roles,
      memberRole,
      nonMemberRole,
      formerOwnerRole,
    };
    this.#groupRoles.set(conversationId, cloneGroupRoles(next));
    return cloneGroupRoles(next);
  }

  async loadGroupMembers(
    conversationId: string,
  ): Promise<readonly GroupMember[]> {
    await Promise.resolve();
    if (!this.#conversations.some((item) => item.id === conversationId)) {
      throw new Error('群聊不存在。');
    }
    let members = this.#groupMembers.get(conversationId);
    if (members === undefined) {
      const conversation = this.#conversations.find(
        (item) => item.id === conversationId,
      );
      members =
        conversation === undefined
          ? []
          : buildGroupMembers(conversation);
      this.#groupMembers.set(conversationId, members);
    }
    return members.map((member) => ({ ...member }));
  }

  async updateMemberRole(
    conversationId: string,
    userId: string,
    role: string,
  ): Promise<GroupMember> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能修改成员角色。');
    }
    const members = this.#groupMembers.get(conversationId);
    const target = members?.find((member) => member.userId === userId);
    if (target === undefined) {
      throw new Error('成员不存在。');
    }
    if (target.role === 'owner') {
      throw new Error('不能修改群主角色。');
    }
    if (role === 'owner') {
      throw new Error('不能把成员设为群主。');
    }
    const settings = this.#groupRoles.get(conversationId);
    if (settings?.roles[role] === undefined) {
      throw new Error('角色不存在。');
    }
    if (role === settings.nonMemberRole) {
      throw new Error('不能把成员分配到访客角色。');
    }
    await Promise.resolve();
    const next: GroupMember = { ...target, role };
    this.#groupMembers.set(
      conversationId,
      (members ?? []).map((member) =>
        member.userId === userId ? next : member,
      ),
    );
    return next;
  }

  async createGroupRole(
    conversationId: string,
    name: string,
    rank: number,
  ): Promise<GroupRolesSettings> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能新建角色。');
    }
    const trimmed = name.trim();
    if (trimmed === '' || trimmed === 'owner' || trimmed.includes('/')) {
      throw new Error('角色名称无效。');
    }
    if (!Number.isInteger(rank) || rank < 0 || rank >= 1000) {
      throw new Error('角色等级需要是 0–999 的整数。');
    }
    const settings = this.#groupRoles.get(conversationId);
    if (settings === undefined) {
      throw new Error('群聊不存在。');
    }
    if (settings.roles[trimmed] !== undefined) {
      throw new Error('角色名称已存在。');
    }
    if (
      Object.entries(settings.roles).some(
        ([key, role]) => key !== trimmed && role.rank === rank,
      )
    ) {
      throw new Error('角色等级不能重复。');
    }
    await Promise.resolve();
    const next: GroupRolesSettings = {
      ...settings,
      roles: {
        ...settings.roles,
        [trimmed]: { rank, permissions: [] },
      },
    };
    this.#groupRoles.set(conversationId, cloneGroupRoles(next));
    return cloneGroupRoles(next);
  }

  async deleteGroupRole(
    conversationId: string,
    name: string,
  ): Promise<GroupRolesSettings> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能删除角色。');
    }
    if (name === 'owner') {
      throw new Error('不能删除群主角色。');
    }
    const settings = this.#groupRoles.get(conversationId);
    if (settings === undefined || settings.roles[name] === undefined) {
      throw new Error('角色不存在。');
    }
    if (
      this.#groupMembers
        .get(conversationId)
        ?.some((member) => member.role === name) === true
    ) {
      throw new Error('角色正在被成员使用，不能删除。');
    }
    if (
      settings.memberRole === name ||
      settings.nonMemberRole === name ||
      settings.formerOwnerRole === name
    ) {
      throw new Error('角色正在作为默认角色使用，不能删除。');
    }
    await Promise.resolve();
    const roles = { ...settings.roles };
    delete roles[name];
    const next: GroupRolesSettings = { ...settings, roles };
    this.#groupRoles.set(conversationId, cloneGroupRoles(next));
    return cloneGroupRoles(next);
  }

  async updateGroupRoleBindings(
    conversationId: string,
    bindings: GroupRoleBindings,
  ): Promise<GroupRolesSettings> {
    if (this.#auth.status !== 'signed-in') {
      throw new Error('游客只能浏览，登录后才能修改默认角色。');
    }
    const settings = this.#groupRoles.get(conversationId);
    if (settings === undefined) {
      throw new Error('群聊不存在。');
    }
    const roles = settings.roles;
    const exists = (name: string): boolean =>
      roles[name] !== undefined;
    if (
      bindings.memberRole === 'owner' ||
      bindings.memberRole === 'visitor' ||
      !exists(bindings.memberRole)
    ) {
      throw new Error('默认成员角色无效。');
    }
    if (
      bindings.nonMemberRole === 'owner' ||
      bindings.nonMemberRole === bindings.memberRole ||
      !exists(bindings.nonMemberRole)
    ) {
      throw new Error('默认访客角色无效。');
    }
    if (
      bindings.formerOwnerRole === 'owner' ||
      bindings.formerOwnerRole === bindings.nonMemberRole ||
      !exists(bindings.formerOwnerRole)
    ) {
      throw new Error('前任群主角色无效。');
    }
    await Promise.resolve();
    const next: GroupRolesSettings = {
      ...settings,
      memberRole: bindings.memberRole,
      nonMemberRole: bindings.nonMemberRole,
      formerOwnerRole: bindings.formerOwnerRole,
    };
    this.#groupRoles.set(conversationId, cloneGroupRoles(next));
    return cloneGroupRoles(next);
  }

  async loadGroupInvites(
    conversationId: string,
  ): Promise<readonly GroupInvite[]> {
    await Promise.resolve();
    if (!this.#conversations.some((item) => item.id === conversationId)) {
      throw new Error('群聊不存在。');
    }
    let invites = this.#groupInvites.get(conversationId);
    if (invites === undefined) {
      const conversation = this.#conversations.find(
        (item) => item.id === conversationId,
      );
      invites =
        conversation === undefined
          ? []
          : buildGroupInvites(conversation);
      this.#groupInvites.set(conversationId, invites);
    }
    return invites.map((invite) => ({ ...invite }));
  }

  async loadGroupApplications(
    conversationId: string,
  ): Promise<readonly GroupApplication[]> {
    await Promise.resolve();
    if (!this.#conversations.some((item) => item.id === conversationId)) {
      throw new Error('群聊不存在。');
    }
    let applications = this.#groupApplications.get(conversationId);
    if (applications === undefined) {
      const conversation = this.#conversations.find(
        (item) => item.id === conversationId,
      );
      applications =
        conversation === undefined
          ? []
          : buildGroupApplications(conversation);
      this.#groupApplications.set(conversationId, applications);
    }
    return applications.map((application) => ({ ...application }));
  }

  subscribe(listener: (event: GatewayEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  dispose(): void {
    this.#disposed = true;
    this.#listeners.clear();
  }

  private emit(event: GatewayEvent): void {
    if (this.#disposed) return;
    for (const listener of [...this.#listeners]) {
      listener(event);
    }
  }

  #setAuth(state: AuthState): void {
    this.#auth = state;
    this.emit({ type: 'auth', state });
  }

  #setConnection(state: ConnectionState): void {
    this.#connection = state;
    this.emit({ type: 'connection', state });
  }

  #updateConversation(
    id: string,
    patch: Partial<
      Pick<
        ConversationSummary,
        'name' | 'initials' | 'preview' | 'time' | 'unreadCount'
      >
    >,
  ): void {
    const current = this.#conversations.find((item) => item.id === id);
    if (current === undefined) return;
    const next: ConversationSummary = { ...current, ...patch };
    this.#conversations = this.#conversations.map((item) =>
      item.id === id ? next : item,
    );
    this.emit({ type: 'conversation', conversation: next });
  }
}
