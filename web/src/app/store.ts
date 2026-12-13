import { Signal } from '../signal.js';
import type {
  AuthState,
  ChatMessage,
  ConnectionState,
  ConversationListState,
  ConversationSummary,
  CreateGroupInput,
  GroupApplication,
  GroupInvite,
  GroupMember,
  GroupRoleBindings,
  GroupRolesSettings,
  GroupSettings,
  LoginInput,
  MessagePage,
  MessageViewState,
  RegisterInput,
} from './model/index.js';
import { isConnectionWritable } from './model/connection.js';
import type { ChatGateway, GatewayEvent } from './gateway/chat-gateway.js';

const EMPTY_MESSAGE_STATE: MessageViewState = {
  status: 'idle',
  messages: [],
  error: null,
  hasMore: false,
  nextCursor: null,
  loadingOlder: false,
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function timeLabel(now: Date = new Date()): string {
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * UI 唯一依赖的聊天 store。
 *
 * 数据来自 ChatGateway；组件不接触 gateway、WebSocket 或真实 Store 路径。
 * 这里同时维护认证、连接、列表、消息页、发送失败等界面所需状态。
 */
export class ChatStore {
  readonly gateway: ChatGateway;

  readonly auth = new Signal<AuthState>({
    status: 'booting',
    session: null,
    error: null,
  });
  readonly connection = new Signal<ConnectionState>({
    status: 'offline',
    detail: null,
  });
  readonly conversations = new Signal<readonly ConversationSummary[]>([]);
  readonly activeId = new Signal<string | null>(null);
  readonly query = new Signal('');
  readonly listState = new Signal<ConversationListState>({
    status: 'idle',
    error: null,
  });
  readonly messagesByConversation = new Signal<
    Readonly<Record<string, MessageViewState>>
  >({});
  readonly sendError = new Signal<string | null>(null);
  readonly groupSettings = new Signal<
    Readonly<Record<string, GroupSettings>>
  >({});
  readonly groupSettingsError = new Signal<string | null>(null);
  readonly groupRoles = new Signal<
    Readonly<Record<string, GroupRolesSettings>>
  >({});
  readonly groupRolesError = new Signal<string | null>(null);
  readonly groupMembers = new Signal<
    Readonly<Record<string, readonly GroupMember[]>>
  >({});
  readonly groupMembersError = new Signal<string | null>(null);
  readonly groupInvites = new Signal<
    Readonly<Record<string, readonly GroupInvite[]>>
  >({});
  readonly groupApplications = new Signal<
    Readonly<Record<string, readonly GroupApplication[]>>
  >({});
  readonly groupAccessError = new Signal<string | null>(null);

  readonly #gatewayUnsubscribe: () => void;
  #startPromise: Promise<void> | null = null;
  #messageSequence = 0;
  #disposed = false;

  constructor(gateway: ChatGateway) {
    this.gateway = gateway;
    this.#gatewayUnsubscribe = gateway.subscribe((event) => {
      this.handleGatewayEvent(event);
    });
  }

  start(): Promise<void> {
    this.#startPromise ??= this.#start();
    return this.#startPromise;
  }

  async refreshConversations(): Promise<void> {
    this.listState.value = { status: 'loading', error: null };
    try {
      const conversations = await this.gateway.listConversations();
      this.conversations.value = conversations;
      this.listState.value = { status: 'ready', error: null };
      const active = this.activeId.value;
      if (
        active !== null &&
        !conversations.some((item) => item.id === active)
      ) {
        this.activeId.value = null;
      }
    } catch (error) {
      this.listState.value = {
        status: 'error',
        error: errorMessage(error),
      };
    }
  }

  async select(id: string): Promise<void> {
    if (!this.conversations.value.some((item) => item.id === id)) {
      return;
    }
    this.sendError.value = null;
    this.activeId.value = id;
    await this.loadMessages(id);
    const state = this.messageState(id);
    const lastSeq = state.messages.at(-1)?.seq ?? 0;
    await this.markRead(id, lastSeq);
  }

  async loadMessages(id: string, older = false): Promise<void> {
    const current = this.messageState(id);
    if (current.status === 'loading' || current.loadingOlder) {
      return;
    }
    if (!older && current.status === 'ready') {
      return;
    }
    if (older && !current.hasMore) {
      return;
    }

    const cursor = older ? current.nextCursor ?? undefined : undefined;
    this.patchMessageState(id, {
      status: older ? current.status : 'loading',
      messages: current.messages,
      error: null,
      hasMore: current.hasMore,
      nextCursor: current.nextCursor,
      loadingOlder: older,
    });

    try {
      const page: MessagePage = await this.gateway.loadMessages(id, cursor);
      const messages = older
        ? [...page.messages, ...current.messages]
        : [...page.messages];
      this.patchMessageState(id, {
        status: 'ready',
        messages,
        error: null,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
        loadingOlder: false,
      });
    } catch (error) {
      this.patchMessageState(id, {
        status: 'error',
        messages: current.messages,
        error: errorMessage(error),
        hasMore: current.hasMore,
        nextCursor: current.nextCursor,
        loadingOlder: false,
      });
    }
  }

  async loadOlderMessages(): Promise<void> {
    const id = this.activeId.value;
    if (id !== null) {
      await this.loadMessages(id, true);
    }
  }

  async markRead(id: string, upToSeq: number): Promise<void> {
    this.updateConversationSummary(id, { unreadCount: 0 });
    try {
      await this.gateway.markRead(id, upToSeq);
    } catch {
      /* 读标记失败不阻塞界面，下次 refresh 会纠正 */
    }
  }

  async sendMessage(text: string): Promise<ChatMessage | null> {
    this.sendError.value = null;
    const blocked = this.sendBlockedReason;
    if (blocked !== null) {
      this.sendError.value = blocked;
      return null;
    }

    const conversation = this.activeConversation;
    const content = text.trim();
    if (conversation === null || content === '') {
      return null;
    }

    this.#messageSequence += 1;
    const clientId = `local-${this.#messageSequence}`;
    const now = timeLabel();
    const optimistic: ChatMessage = {
      id: clientId,
      conversationId: conversation.id,
      authorId: 'me',
      authorName: '我',
      initials: '我',
      text: content,
      time: now,
      mine: true,
      status: 'sending',
      clientId,
    };

    this.appendMessage(conversation.id, optimistic);
    this.updateConversationSummary(conversation.id, {
      preview: `我：${content}`,
      time: now,
      unreadCount: 0,
    });

    try {
      const sent = await this.gateway.sendMessage({
        conversationId: conversation.id,
        text: content,
        clientId,
      });
      this.replaceMessage(conversation.id, clientId, {
        ...sent,
        status: 'sent',
        clientId,
      });
      this.updateConversationSummary(conversation.id, {
        preview: `我：${sent.text}`,
        time: sent.time,
      });
      return sent;
    } catch (error) {
      const reason = errorMessage(error);
      this.replaceMessage(conversation.id, clientId, {
        ...optimistic,
        status: 'failed',
      });
      this.sendError.value = reason;
      return null;
    }
  }

  async retryMessage(clientId: string): Promise<void> {
    const id = this.activeId.value;
    if (id === null) return;
    const state = this.messageState(id);
    const failed = state.messages.find(
      (message) => message.clientId === clientId && message.status === 'failed',
    );
    if (failed === undefined) return;

    this.replaceMessage(id, clientId, {
      ...failed,
      status: 'sending',
    });
    try {
      const sent = await this.gateway.sendMessage({
        conversationId: id,
        text: failed.text,
        clientId,
      });
      this.replaceMessage(id, clientId, {
        ...sent,
        status: 'sent',
        clientId,
      });
    } catch (error) {
      this.replaceMessage(id, clientId, {
        ...failed,
        status: 'failed',
      });
      this.sendError.value = errorMessage(error);
    }
  }

  async createGroup(name = '未命名群聊'): Promise<ConversationSummary | null> {
    this.sendError.value = null;
    if (!this.canWrite) {
      this.sendError.value = this.writeBlockedReason;
      return null;
    }
    const input: CreateGroupInput = { name };
    try {
      const group = await this.gateway.createGroup(input);
      this.upsertConversation(group);
      this.query.value = '';
      this.activeId.value = group.id;
      await this.loadMessages(group.id);
      return group;
    } catch (error) {
      this.sendError.value = errorMessage(error);
      return null;
    }
  }

  async loadGroupSettings(
    conversationId: string,
  ): Promise<GroupSettings | null> {
    this.groupSettingsError.value = null;
    const cached = this.groupSettings.value[conversationId];
    if (cached !== undefined) {
      return cached;
    }
    try {
      const settings = await this.gateway.loadGroupSettings(
        conversationId,
      );
      this.groupSettings.value = {
        ...this.groupSettings.value,
        [conversationId]: settings,
      };
      return settings;
    } catch (error) {
      this.groupSettingsError.value = errorMessage(error);
      return null;
    }
  }

  async saveGroupSettings(
    conversationId: string,
    settings: GroupSettings,
  ): Promise<GroupSettings | null> {
    this.groupSettingsError.value = null;
    if (!this.canWrite) {
      this.groupSettingsError.value = this.writeBlockedReason;
      return null;
    }
    try {
      const saved = await this.gateway.updateGroupSettings(
        conversationId,
        settings,
      );
      this.groupSettings.value = {
        ...this.groupSettings.value,
        [conversationId]: saved,
      };
      const name = saved.name.trim();
      this.updateConversationSummary(conversationId, {
        name: saved.name,
        initials: name === '' ? '群' : name.slice(0, 2),
      });
      return saved;
    } catch (error) {
      this.groupSettingsError.value = errorMessage(error);
      return null;
    }
  }

  async loadGroupRoles(
    conversationId: string,
  ): Promise<GroupRolesSettings | null> {
    this.groupRolesError.value = null;
    const cached = this.groupRoles.value[conversationId];
    if (cached !== undefined) {
      return cached;
    }
    try {
      const roles = await this.gateway.loadGroupRoles(conversationId);
      this.groupRoles.value = {
        ...this.groupRoles.value,
        [conversationId]: roles,
      };
      return roles;
    } catch (error) {
      this.groupRolesError.value = errorMessage(error);
      return null;
    }
  }

  async saveGroupRoles(
    conversationId: string,
    settings: GroupRolesSettings,
  ): Promise<GroupRolesSettings | null> {
    this.groupRolesError.value = null;
    if (!this.canWrite) {
      this.groupRolesError.value = this.writeBlockedReason;
      return null;
    }
    try {
      const saved = await this.gateway.updateGroupRoles(
        conversationId,
        settings,
      );
      this.groupRoles.value = {
        ...this.groupRoles.value,
        [conversationId]: saved,
      };
      return saved;
    } catch (error) {
      this.groupRolesError.value = errorMessage(error);
      return null;
    }
  }

  async loadGroupMembers(
    conversationId: string,
  ): Promise<readonly GroupMember[] | null> {
    this.groupMembersError.value = null;
    const cached = this.groupMembers.value[conversationId];
    if (cached !== undefined) {
      return cached;
    }
    try {
      const members = await this.gateway.loadGroupMembers(
        conversationId,
      );
      this.groupMembers.value = {
        ...this.groupMembers.value,
        [conversationId]: members,
      };
      return members;
    } catch (error) {
      this.groupMembersError.value = errorMessage(error);
      return null;
    }
  }

  async loadGroupInvites(
    conversationId: string,
  ): Promise<readonly GroupInvite[] | null> {
    this.groupAccessError.value = null;
    const cached = this.groupInvites.value[conversationId];
    if (cached !== undefined) {
      return cached;
    }
    try {
      const invites = await this.gateway.loadGroupInvites(
        conversationId,
      );
      this.groupInvites.value = {
        ...this.groupInvites.value,
        [conversationId]: invites,
      };
      return invites;
    } catch (error) {
      this.groupAccessError.value = errorMessage(error);
      return null;
    }
  }

  async loadGroupApplications(
    conversationId: string,
  ): Promise<readonly GroupApplication[] | null> {
    this.groupAccessError.value = null;
    const cached = this.groupApplications.value[conversationId];
    if (cached !== undefined) {
      return cached;
    }
    try {
      const applications = await this.gateway.loadGroupApplications(
        conversationId,
      );
      this.groupApplications.value = {
        ...this.groupApplications.value,
        [conversationId]: applications,
      };
      return applications;
    } catch (error) {
      this.groupAccessError.value = errorMessage(error);
      return null;
    }
  }

  clearGroupAccessError(): void {
    this.groupAccessError.value = null;
  }

  async updateMemberRole(
    conversationId: string,
    userId: string,
    role: string,
  ): Promise<GroupMember | null> {
    this.groupMembersError.value = null;
    if (!this.canWrite) {
      this.groupMembersError.value = this.writeBlockedReason;
      return null;
    }
    try {
      const member = await this.gateway.updateMemberRole(
        conversationId,
        userId,
        role,
      );
      const current = this.groupMembers.value[conversationId] ?? [];
      this.groupMembers.value = {
        ...this.groupMembers.value,
        [conversationId]: current.map((item) =>
          item.userId === userId ? member : item,
        ),
      };
      return member;
    } catch (error) {
      this.groupMembersError.value = errorMessage(error);
      return null;
    }
  }

  async createGroupRole(
    conversationId: string,
    name: string,
    rank: number,
  ): Promise<GroupRolesSettings | null> {
    this.groupRolesError.value = null;
    if (!this.canWrite) {
      this.groupRolesError.value = this.writeBlockedReason;
      return null;
    }
    try {
      const roles = await this.gateway.createGroupRole(
        conversationId,
        name,
        rank,
      );
      this.groupRoles.value = {
        ...this.groupRoles.value,
        [conversationId]: roles,
      };
      return roles;
    } catch (error) {
      this.groupRolesError.value = errorMessage(error);
      return null;
    }
  }

  async deleteGroupRole(
    conversationId: string,
    name: string,
  ): Promise<GroupRolesSettings | null> {
    this.groupRolesError.value = null;
    if (!this.canWrite) {
      this.groupRolesError.value = this.writeBlockedReason;
      return null;
    }
    try {
      const roles = await this.gateway.deleteGroupRole(
        conversationId,
        name,
      );
      this.groupRoles.value = {
        ...this.groupRoles.value,
        [conversationId]: roles,
      };
      return roles;
    } catch (error) {
      this.groupRolesError.value = errorMessage(error);
      return null;
    }
  }

  async updateGroupRoleBindings(
    conversationId: string,
    bindings: GroupRoleBindings,
  ): Promise<GroupRolesSettings | null> {
    this.groupRolesError.value = null;
    if (!this.canWrite) {
      this.groupRolesError.value = this.writeBlockedReason;
      return null;
    }
    try {
      const roles = await this.gateway.updateGroupRoleBindings(
        conversationId,
        bindings,
      );
      this.groupRoles.value = {
        ...this.groupRoles.value,
        [conversationId]: roles,
      };
      return roles;
    } catch (error) {
      this.groupRolesError.value = errorMessage(error);
      return null;
    }
  }

  clearGroupMembersError(): void {
    this.groupMembersError.value = null;
  }

  clearGroupRolesError(): void {
    this.groupRolesError.value = null;
  }

  clearGroupSettingsError(): void {
    this.groupSettingsError.value = null;
  }

  async enterGuest(): Promise<void> {
    try {
      this.auth.value = await this.gateway.enterGuest();
    } catch (error) {
      this.setAuthError(errorMessage(error));
    }
  }

  async login(input: LoginInput): Promise<void> {
    this.auth.value = {
      status: 'signing-in',
      session: this.auth.value.session,
      error: null,
    };
    try {
      this.auth.value = await this.gateway.login(input);
    } catch (error) {
      this.setAuthError(errorMessage(error));
    }
  }

  async register(input: RegisterInput): Promise<void> {
    this.auth.value = {
      status: 'registering',
      session: this.auth.value.session,
      error: null,
    };
    try {
      this.auth.value = await this.gateway.register(input);
    } catch (error) {
      this.setAuthError(errorMessage(error));
    }
  }

  async logout(): Promise<void> {
    try {
      await this.gateway.logout();
      this.auth.value = {
        status: 'signed-out',
        session: null,
        error: null,
      };
      this.sendError.value = null;
    } catch (error) {
      this.setAuthError(errorMessage(error));
    }
  }

  async reconnect(): Promise<void> {
    this.connection.value = { status: 'connecting', detail: null };
    try {
      await this.gateway.connect();
      this.connection.value = this.gateway.getConnectionState();
      if (this.listState.value.status === 'error') {
        await this.refreshConversations();
      }
    } catch (error) {
      this.connection.value = {
        status: 'offline',
        detail: errorMessage(error),
      };
    }
  }

  get activeConversation(): ConversationSummary | null {
    const id = this.activeId.value;
    if (id === null) return null;
    return this.conversations.value.find((item) => item.id === id) ?? null;
  }

  get visibleConversations(): readonly ConversationSummary[] {
    const query = this.query.value.trim().toLowerCase();
    if (query === '') return this.conversations.value;
    return this.conversations.value.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.preview.toLowerCase().includes(query),
    );
  }

  get activeMessageState(): MessageViewState {
    const id = this.activeId.value;
    return id === null ? EMPTY_MESSAGE_STATE : this.messageState(id);
  }

  get canWrite(): boolean {
    return (
      this.auth.value.status === 'signed-in' &&
      isConnectionWritable(this.connection.value.status)
    );
  }

  get isGuest(): boolean {
    return this.auth.value.status === 'guest';
  }

  get sendBlockedReason(): string | null {
    if (this.auth.value.status === 'guest') {
      return '游客只能浏览，登录后才能发送消息。';
    }
    if (this.auth.value.status !== 'signed-in') {
      return '登录后才能发送消息。';
    }
    if (!isConnectionWritable(this.connection.value.status)) {
      return '连接已断开，恢复后才能发送。';
    }
    if (this.activeId.value === null) {
      return '请选择会话。';
    }
    if (this.activeMessageState.status === 'loading') {
      return '消息加载中。';
    }
    return null;
  }

  get writeBlockedReason(): string {
    if (this.auth.value.status === 'guest') {
      return '游客只能浏览，登录后才能操作。';
    }
    if (this.auth.value.status !== 'signed-in') {
      return '登录后才能操作。';
    }
    if (!isConnectionWritable(this.connection.value.status)) {
      return '连接已断开，恢复后才能操作。';
    }
    return '';
  }

  messageState(id: string): MessageViewState {
    return this.messagesByConversation.value[id] ?? EMPTY_MESSAGE_STATE;
  }

  setQuery(query: string): void {
    this.query.value = query;
  }

  clearSendError(): void {
    this.sendError.value = null;
  }

  clearAuthError(): void {
    if (this.auth.value.status !== 'error') {
      return;
    }
    this.auth.value = {
      status: 'signed-out',
      session: this.auth.value.session,
      error: null,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#gatewayUnsubscribe();
    this.gateway.dispose();
  }

  async #start(): Promise<void> {
    this.auth.value = {
      status: 'booting',
      session: null,
      error: null,
    };
    this.connection.value = { status: 'connecting', detail: null };
    this.listState.value = { status: 'loading', error: null };

    try {
      await this.gateway.start();
      this.connection.value = this.gateway.getConnectionState();
      this.auth.value = this.gateway.getAuthState();
      await this.refreshConversations();
      if (this.conversations.value.length > 0) {
        const first = this.conversations.value[0];
        if (first !== undefined) {
          this.activeId.value = first.id;
          await this.loadMessages(first.id);
        }
      }
    } catch (error) {
      const message = errorMessage(error);
      this.connection.value = {
        status: 'offline',
        detail: message,
      };
      this.auth.value = this.gateway.getAuthState();
      this.listState.value = { status: 'error', error: message };
    }
  }

  private handleGatewayEvent(event: GatewayEvent): void {
    switch (event.type) {
      case 'auth':
        this.auth.value = event.state;
        return;
      case 'connection':
        this.connection.value = event.state;
        return;
      case 'conversation':
        this.upsertConversation(event.conversation);
        return;
      case 'message':
        this.handleMessageEvent(event.message);
        return;
    }
  }

  private handleMessageEvent(message: ChatMessage): void {
    const state = this.messageState(message.conversationId);
    if (message.clientId !== undefined) {
      const existing = state.messages.find(
        (item) => item.clientId === message.clientId,
      );
      if (existing !== undefined) {
        this.replaceMessage(message.conversationId, message.clientId, {
          ...message,
          status: message.status === 'sending' ? 'sent' : message.status,
        });
        return;
      }
    }
    if (
      !state.messages.some((item) => item.id === message.id) &&
      state.status === 'ready'
    ) {
      this.appendMessage(message.conversationId, message);
    }
  }

  private appendMessage(id: string, message: ChatMessage): void {
    const state = this.messageState(id);
    this.patchMessageState(id, {
      ...state,
      status: state.status === 'idle' ? 'ready' : state.status,
      messages: [...state.messages, message],
    });
  }

  private replaceMessage(
    id: string,
    clientId: string,
    next: ChatMessage,
  ): void {
    const state = this.messageState(id);
    this.patchMessageState(id, {
      ...state,
      messages: state.messages.map((message) =>
        message.clientId === clientId ? next : message,
      ),
    });
  }

  private patchMessageState(
    id: string,
    state: MessageViewState,
  ): void {
    this.messagesByConversation.value = {
      ...this.messagesByConversation.value,
      [id]: state,
    };
  }

  private upsertConversation(conversation: ConversationSummary): void {
    const current = this.conversations.value;
    const exists = current.some((item) => item.id === conversation.id);
    this.conversations.value = exists
      ? current.map((item) =>
          item.id === conversation.id ? conversation : item,
        )
      : [conversation, ...current];
  }

  private updateConversationSummary(
    id: string,
    patch: Partial<
      Pick<
        ConversationSummary,
        'name' | 'initials' | 'preview' | 'time' | 'unreadCount'
      >
    >,
  ): void {
    this.conversations.value = this.conversations.value.map((item) =>
      item.id === id ? { ...item, ...patch } : item,
    );
  }

  private setAuthError(error: string): void {
    this.auth.value = {
      status: 'error',
      session: this.auth.value.session,
      error,
    };
  }
}
