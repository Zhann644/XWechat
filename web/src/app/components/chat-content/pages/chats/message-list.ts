import {
  ColumnComponent,
  Text,
  type Component,
} from '@/core/index.js';
import { MessageItem } from '@/app/components/chat-content/pages/chats/message-item.js';
import type { ChatState } from '@/app/state.js';

export class MessageListComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #id: string;
  readonly #views: Component[] = [];
  readonly #unsubscribers: Array<() => void> = [];

  constructor(state: ChatState, id: string) {
    super();
    this.#state = state;
    this.#id = id;
    this.flex(1)
      .min_height(0)
      .gap(14)
      .padding('20px 24px')
      .overflowY('auto');
  }

  protected override onMount(): void {
    this.subscribe();
    this.render();
    this.scrollToBottom();
  }

  protected override onUnmount(): void {
    this.unsubscribe();
  }

  protected override onDispose(): void {
    this.unsubscribe();
    this.disposeViews();
  }

  private subscribe(): void {
    if (this.#unsubscribers.length > 0) return;
    this.#unsubscribers.push(
      this.#state.messages.subscribe(() => this.render()),
    );
  }

  private unsubscribe(): void {
    for (const unsubscribe of this.#unsubscribers) unsubscribe();
    this.#unsubscribers.length = 0;
  }

  private render(): void {
    this.disposeViews();

    const messages = this.#state.messages.value[this.#id] ?? [];
    if (messages.length === 0) {
      this.mountEmpty('还没有消息');
      return;
    }

    for (const message of messages) {
      const item = MessageItem(message);
      this.addChild(item);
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
    this.addChild(empty);
    this.#views.push(empty);
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      this.removeChild(view);
      view.dispose();
    }
    this.#views.length = 0;
  }

  private scrollToBottom(): void {
    this.element.scrollTop = this.element.scrollHeight;
  }
}

export function MessageList(
  state: ChatState,
  id: string,
): MessageListComponent {
  return new MessageListComponent(state, id);
}
