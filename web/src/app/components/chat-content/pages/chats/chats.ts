import { ColumnComponent } from '@/core/index.js';
import { ChatHeader } from '@/app/components/chat-content/pages/chats/chat-header.js';
import { Composer } from '@/app/components/chat-content/pages/chats/composer.js';
import { MessageList } from '@/app/components/chat-content/pages/chats/message-list.js';
import type { ChatState } from '@/app/state.js';

export class ChatsPageComponent extends ColumnComponent {
  constructor(state: ChatState, id: string) {
    super();
    this.flex(1).min_height(0);
    this.addChild(ChatHeader(state, id));
    this.addChild(MessageList(state, id));
    this.addChild(Composer(state));
  }
}

export function ChatsPage(
  state: ChatState,
  id: string,
): ChatsPageComponent {
  return new ChatsPageComponent(state, id);
}
