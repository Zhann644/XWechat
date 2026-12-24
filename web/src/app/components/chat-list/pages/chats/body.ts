import {
  ColumnComponent,
  Text,
  type Component,
} from '@/core/index.js';
import { ChatListItem } from '@/app/components/chat-list/pages/chats/item.js';
import type { ChatState } from '@/app/state.js';

export class ChatListBodyComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #views: Component[] = [];
  readonly #unsubscribers: Array<() => void> = [];

  constructor(state: ChatState) {
    super();
    this.#state = state;
    this.flex(1)
      .min_height(0)
      .gap(2)
      .padding('0 8px 12px')
      .overflowY('auto');
  }

  protected override onMount(): void {
    this.subscribe();
    this.render();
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
      this.#state.query.subscribe(() => this.render()),
      this.#state.activeId.subscribe(() => this.render()),
      this.#state.conversations.subscribe(() => this.render()),
    );
  }

  private unsubscribe(): void {
    for (const unsubscribe of this.#unsubscribers) unsubscribe();
    this.#unsubscribers.length = 0;
  }

  private render(): void {
    this.disposeViews();

    const conversations = this.#state.visibleConversations;
    if (conversations.length === 0) {
      const empty = Text('没有匹配的会话')
        .padding('24px 8px')
        .color('var(--xw-text-faint)')
        .fontSize(11.5)
        .textAlign('center');
      this.addChild(empty);
      this.#views.push(empty);
      return;
    }

    for (const conversation of conversations) {
      const item = ChatListItem(this.#state, conversation);
      this.addChild(item);
      this.#views.push(item);
    }
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      this.removeChild(view);
      view.dispose();
    }
    this.#views.length = 0;
  }
}

export function ChatListBody(state: ChatState): ChatListBodyComponent {
  return new ChatListBodyComponent(state);
}
