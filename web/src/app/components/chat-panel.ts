import { ColumnComponent } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import { ChatHeader } from './chat-header.js';
import { Composer, type ComposerComponent } from './composer.js';
import { MessageList, type MessageListComponent } from './message-list.js';

/** 聊天区：头部、可复用的消息列表和输入区。 */
export class ChatPanelComponent extends ColumnComponent {
  readonly #composer: ComposerComponent;

  constructor(store: ChatStore) {
    super();
    this.className('xw-chat')
      .attr('data-testid', 'chat')
      .attr('role', 'region')
      .attr('aria-label', '聊天区');

    let composer!: ComposerComponent;
    let messageList!: MessageListComponent;

    this.buildChildren(() => {
      ChatHeader(store);
      messageList = MessageList(store);
      composer = Composer();
    });

    this.#composer = composer;
    messageList.onEmptyAction(() => {
      this.focusComposer();
    });
    composer.onSend((text) => {
      store.sendMessage(text);
    });
  }

  focusComposer(): void {
    this.#composer.focus();
  }
}

export function ChatPanel(store: ChatStore): ChatPanelComponent {
  const panel = new ChatPanelComponent(store);
  registerChild(panel);
  return panel;
}
