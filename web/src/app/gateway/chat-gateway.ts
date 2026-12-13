import type {
  AuthState,
  ChatMessage,
  ConnectionState,
  ConversationSummary,
  CreateGroupInput,
  GroupRoleBindings,
  GroupApplication,
  GroupInvite,
  GroupMember,
  GroupRolesSettings,
  GroupSettings,
  LoginInput,
  MessagePage,
  RegisterInput,
  SendMessageInput,
} from '../model/index.js';

export type GatewayEvent =
  | { readonly type: 'auth'; readonly state: AuthState }
  | { readonly type: 'connection'; readonly state: ConnectionState }
  | {
      readonly type: 'conversation';
      readonly conversation: ConversationSummary;
    }
  | { readonly type: 'message'; readonly message: ChatMessage };

/**
 * Web UI 与真实数据层之间的最小端口。
 *
 * UI 只依赖 ChatStore 和领域类型；这个接口只由 ChatStore 实现方使用。
 * 真实 RemoteChatGateway 以后把 WebSocket `call/return/event` 映射到这里。
 */
export interface ChatGateway {
  start(): Promise<void>;
  connect(): Promise<void>;
  disconnect(): void;

  getAuthState(): AuthState;
  enterGuest(): Promise<AuthState>;
  login(input: LoginInput): Promise<AuthState>;
  register(input: RegisterInput): Promise<AuthState>;
  logout(): Promise<void>;

  getConnectionState(): ConnectionState;

  listConversations(): Promise<readonly ConversationSummary[]>;
  loadMessages(
    conversationId: string,
    cursor?: string,
  ): Promise<MessagePage>;
  sendMessage(input: SendMessageInput): Promise<ChatMessage>;
  markRead(conversationId: string, upToSeq: number): Promise<void>;
  createGroup(input: CreateGroupInput): Promise<ConversationSummary>;
  loadGroupSettings(conversationId: string): Promise<GroupSettings>;
  updateGroupSettings(
    conversationId: string,
    settings: GroupSettings,
  ): Promise<GroupSettings>;
  loadGroupRoles(conversationId: string): Promise<GroupRolesSettings>;
  updateGroupRoles(
    conversationId: string,
    settings: GroupRolesSettings,
  ): Promise<GroupRolesSettings>;
  createGroupRole(
    conversationId: string,
    name: string,
    rank: number,
  ): Promise<GroupRolesSettings>;
  deleteGroupRole(
    conversationId: string,
    name: string,
  ): Promise<GroupRolesSettings>;
  updateGroupRoleBindings(
    conversationId: string,
    bindings: GroupRoleBindings,
  ): Promise<GroupRolesSettings>;
  loadGroupMembers(
    conversationId: string,
  ): Promise<readonly GroupMember[]>;
  loadGroupInvites(
    conversationId: string,
  ): Promise<readonly GroupInvite[]>;
  loadGroupApplications(
    conversationId: string,
  ): Promise<readonly GroupApplication[]>;
  updateMemberRole(
    conversationId: string,
    userId: string,
    role: string,
  ): Promise<GroupMember>;

  subscribe(listener: (event: GatewayEvent) => void): () => void;
  dispose(): void;
}

export interface ChatGatewayOptions {
  readonly auth?: AuthState;
  readonly connection?: ConnectionState;
}
