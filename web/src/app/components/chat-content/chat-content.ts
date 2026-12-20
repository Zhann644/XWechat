import { ColumnComponent } from '@/core/index.js';
import { ChatHeader } from '@/app/components/chat-content/chat-header.js';
import { Composer } from '@/app/components/chat-content/composer.js';
import { MessageList } from '@/app/components/chat-content/message-list.js';
import type { ChatState } from '@/app/state.js';

export class ChatContentComponent extends ColumnComponent {
  constructor(state: ChatState) {
    super();
    this.flex(1)
      .min_width(0)
      .height('100%')
      .background('var(--xw-bg)');

    this.addChild(ChatHeader(state));
    this.addChild(MessageList(state));
    this.addChild(Composer(state));
  }
}

export function ChatContent(state: ChatState): ChatContentComponent {
  return new ChatContentComponent(state);
}
