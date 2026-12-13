import type {
  AuthSession,
  AuthState,
  ChatMessage,
  ConnectionState,
  ConversationSummary,
  CreateGroupInput,
  LoginInput,
  MessagePage,
  RegisterInput,
  SendMessageInput,
} from '../model/index.js';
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
    this.emit({ type: 'conversation', conversation: summary });
    return summary;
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
      Pick<ConversationSummary, 'preview' | 'time' | 'unreadCount'>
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
