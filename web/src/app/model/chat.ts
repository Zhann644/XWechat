export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type MessageStatus = 'sending' | 'sent' | 'failed';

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
  readonly clientId?: string;
}

export interface MessagePage {
  readonly messages: readonly ChatMessage[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export interface MessageViewState {
  readonly status: LoadStatus;
  readonly messages: readonly ChatMessage[];
  readonly error: string | null;
}

export interface ConversationListState {
  readonly status: LoadStatus;
  readonly error: string | null;
}
