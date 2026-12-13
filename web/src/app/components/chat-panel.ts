import { ColumnComponent } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import { ChatHeader, type ChatHeaderComponent } from './chat-header.js';
import { Composer, type ComposerComponent } from './composer.js';
import { ConnectionBanner } from './connection-banner.js';
import { MessageList, type MessageListComponent } from './message-list.js';

/** 聊天区：连接状态条、头部、消息列表和输入区。 */
export class ChatPanelComponent extends ColumnComponent {
  readonly #composer: ComposerComponent;
  readonly #header: ChatHeaderComponent;
  readonly #unsubscribers: Array<() => void> = [];
  #onGroupInfo: (() => void) | null = null;

  constructor(store: ChatStore) {
    super();
    this.className('xw-chat')
      .attr('data-testid', 'chat')
      .attr('role', 'region')
      .attr('aria-label', '聊天区');

    let composer!: ComposerComponent;
    let messageList!: MessageListComponent;
    let header!: ChatHeaderComponent;

    this.buildChildren(() => {
      header = ChatHeader(store);
      header.onGroupInfo(() => {
        this.#onGroupInfo?.();
      });
      ConnectionBanner(store);
      messageList = MessageList(store);
      composer = Composer();
    });

    this.#header = header;
    this.#composer = composer;
    messageList.onEmptyAction(() => {
      this.focusComposer();
    });
    composer.onSend((text) => {
      void store.sendMessage(text);
    });

    const syncComposer = (): void => {
      this.#composer.setBlockedReason(store.sendBlockedReason);
      messageList.setCanCompose(store.sendBlockedReason === null);
    };
    this.#unsubscribers.push(
      store.auth.subscribe(syncComposer),
      store.connection.subscribe(syncComposer),
      store.activeId.subscribe(syncComposer),
      store.messagesByConversation.subscribe(syncComposer),
    );
    syncComposer();
  }

  onGroupInfo(listener: () => void): this {
    this.#onGroupInfo = listener;
    return this;
  }

  focusComposer(): void {
    this.#composer.focus();
  }

  focusGroupInfo(): void {
    this.#header.focusGroupInfo();
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
  }
}

export function ChatPanel(store: ChatStore): ChatPanelComponent {
  const panel = new ChatPanelComponent(store);
  registerChild(panel);
  return panel;
}
