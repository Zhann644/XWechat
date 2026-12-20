import {
  ColumnComponent,
  Text,
  type Component,
} from '@/core/index.js';
import { MessageItem } from '@/app/components/chat-content/pages/chats/message-item.js';
import type { ChatState } from '@/app/state.js';

export class MessageListComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #views: Component[] = [];
  readonly #unsubscribers: Array<() => void> = [];

  constructor(state: ChatState) {
    super();
    this.#state = state;
    this.flex(1)
      .min_height(0)
      .gap(14)
      .padding('20px 24px')
      .overflowY('auto')
      .scrollbar();

    this.#unsubscribers.push(
      state.activeId.subscribe(() => this.render()),
      state.messages.subscribe(() => this.render()),
    );
    this.render();
  }

  protected override onMount(): void {
    this.scrollToBottom();
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) unsubscribe();
    this.#unsubscribers.length = 0;
    this.disposeViews();
  }

  private render(): void {
    this.disposeViews();
    this.element.replaceChildren();

    const conversation = this.#state.activeConversation;
    if (conversation === undefined) {
      this.mountEmpty('没有会话');
      return;
    }

    const messages = this.#state.messages.value[conversation.id] ?? [];
    if (messages.length === 0) {
      this.mountEmpty('还没有消息');
      return;
    }

    for (const message of messages) {
      const item = MessageItem(message);
      item.mount(this.element);
      this.#views.push(item);
    }
    this.scrollToBottom();
  }

  private mountEmpty(text: string): void {
    const empty = Text(text)
      .padding('40px 0 0')
      .color('var(--xw-text-faint)')
      .fontSize(11.5)
      .textAlign('center');
    empty.mount(this.element);
    this.#views.push(empty);
  }

  private disposeViews(): void {
    for (const view of this.#views) view.dispose();
    this.#views.length = 0;
  }

  private scrollToBottom(): void {
    this.element.scrollTop = this.element.scrollHeight;
  }
}

export function MessageList(state: ChatState): MessageListComponent {
  return new MessageListComponent(state);
}
