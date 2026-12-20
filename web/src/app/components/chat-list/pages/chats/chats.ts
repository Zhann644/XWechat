import { ColumnComponent } from '@/core/index.js';
import { ChatListBody } from '@/app/components/chat-list/pages/chats/body.js';
import { ChatListHeader } from '@/app/components/chat-list/pages/chats/header.js';
import type { ChatState } from '@/app/state.js';

export class ChatsPageComponent extends ColumnComponent {
  constructor(state: ChatState) {
    super();
    this.flex(1).min_height(0);
    this.addChild(ChatListHeader(state));
    this.addChild(ChatListBody(state));
  }
}

export function ChatsPage(state: ChatState): ChatsPageComponent {
  return new ChatsPageComponent(state);
}
