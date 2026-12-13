/** 会话、消息与发送状态。 */

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type MessageStatus = 'sending' | 'sent' | 'failed';

/** 会话列表项只保存摘要，消息单独按会话加载。 */
export interface ConversationSummary {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly memberCount: number;
  readonly unreadCount: number;
  readonly preview: string;
  readonly time: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly conversationId: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly initials: string;
  readonly text: string;
  readonly time: string;
  readonly mine: boolean;
  readonly status: MessageStatus;
  /** 乐观发送时用于和回包对账。 */
  readonly clientId?: string;
  readonly seq?: number;
}

export interface MessagePage {
  readonly messages: readonly ChatMessage[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export interface SendMessageInput {
  readonly conversationId: string;
  readonly text: string;
  readonly clientId: string;
}

export interface CreateGroupInput {
  readonly name: string;
}

export interface ConversationListState {
  readonly status: LoadStatus;
  readonly error: string | null;
}

export interface MessageViewState {
  readonly status: LoadStatus;
  readonly messages: readonly ChatMessage[];
  readonly error: string | null;
  readonly hasMore: boolean;
  readonly nextCursor: string | null;
  readonly loadingOlder: boolean;
}
