import { ColumnComponent } from '@/core/index.js';
import { ChatListBody } from '@/app/components/chat-list/body.js';
import { ChatListHeader } from '@/app/components/chat-list/header.js';
import type { ChatState } from '@/app/state.js';

export class ChatListComponent extends ColumnComponent {
  constructor(state: ChatState) {
    super();
    this.width(300)
      .flex('0 0 300px')
      .height('100%')
      .borderRight('1px solid var(--xw-border)')
      .background('var(--xw-panel)');

    this.addChild(ChatListHeader(state));
    this.addChild(ChatListBody(state));
  }
}

export function ChatList(state: ChatState): ChatListComponent {
  return new ChatListComponent(state);
}
