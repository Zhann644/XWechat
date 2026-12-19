import type {
  AuthState,
  ChatMessage,
  ConnectionState,
  ConversationSummary,
  GroupApplication,
  GroupInvite,
  GroupMember,
  GroupRoleBindings,
  GroupRolesSettings,
  GroupSettings,
  LoginInput,
  MessagePage,
  RegisterInput,
} from '@/app/model/index.js';

export type GatewayEvent =
  | { readonly type: 'auth'; readonly state: AuthState }
  | { readonly type: 'connection'; readonly state: ConnectionState }
  | { readonly type: 'conversation'; readonly conversation: ConversationSummary }
  | { readonly type: 'message'; readonly message: ChatMessage };

export interface SendMessageInput {
  readonly conversationId: string;
  readonly text: string;
  readonly clientId: string;
}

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
  loadMessages(conversationId: string): Promise<MessagePage>;
  sendMessage(input: SendMessageInput): Promise<ChatMessage>;
  markRead(conversationId: string): Promise<void>;
  createGroup(name: string): Promise<ConversationSummary>;

  loadGroupSettings(conversationId: string): Promise<GroupSettings>;
  saveGroupSettings(conversationId: string, settings: GroupSettings): Promise<GroupSettings>;

  loadGroupRoles(conversationId: string): Promise<GroupRolesSettings>;
  saveGroupRoles(conversationId: string, settings: GroupRolesSettings): Promise<GroupRolesSettings>;
  createGroupRole(conversationId: string, name: string, rank: number): Promise<GroupRolesSettings>;
  deleteGroupRole(conversationId: string, name: string): Promise<GroupRolesSettings>;
  updateGroupRoleBindings(conversationId: string, bindings: GroupRoleBindings): Promise<GroupRolesSettings>;

  loadGroupMembers(conversationId: string): Promise<readonly GroupMember[]>;
  updateMemberRole(conversationId: string, userId: string, role: string): Promise<GroupMember>;

  loadGroupInvites(conversationId: string): Promise<readonly GroupInvite[]>;
  loadGroupApplications(conversationId: string): Promise<readonly GroupApplication[]>;

  subscribe(listener: (event: GatewayEvent) => void): () => void;
  dispose(): void;
}
