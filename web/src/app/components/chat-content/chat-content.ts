import {
  ColumnComponent,
  Empty,
  Pages,
  type PagesComponent,
} from '@/core/index.js';
import { ChatsPage } from '@/app/components/chat-content/pages/chats/chats.js';
import type { ChatState } from '@/app/state.js';

export type ChatContentPage = string;

export class ChatContentComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #pages: PagesComponent;
  readonly #known = new Set<string>(['']);
  readonly #unsubscribers: Array<() => void> = [];

  constructor(state: ChatState) {
    super();
    this.#state = state;
    this.flex(1)
      .min_width(0)
      .height('100%')
      .background('var(--xw-bg)');

    const pages = Pages().leave('up').enter('up');
    pages.page('', () => Empty());
    this.#pages = pages;
    this.addChild(pages);
    this.registerConversations();
    this.syncPages();
  }

  get currentPage(): ChatContentPage {
    return this.#pages.currentPage as ChatContentPage;
  }

  page(page: ChatContentPage): this {
    const key = this.#state.conversationById(page) === undefined ? '' : page;
    if (this.#pages.currentPage === key) return this;
    this.#pages.select(key);
    return this;
  }

  protected override onMount(): void {
    this.#unsubscribers.push(
      this.#state.conversations.subscribe(() => {
        this.registerConversations();
        this.syncPages();
      }),
      this.#state.activeId.subscribe(() => this.syncPages()),
    );
    this.syncPages();
  }

  protected override onUnmount(): void {
    this.unsubscribe();
  }

  protected override onDispose(): void {
    this.unsubscribe();
  }

  private unsubscribe(): void {
    for (const unsubscribe of this.#unsubscribers) unsubscribe();
    this.#unsubscribers.length = 0;
  }

  private registerConversations(): void {
    for (const conversation of this.#state.conversations.value) {
      if (this.#known.has(conversation.id)) continue;
      this.#known.add(conversation.id);
      this.#pages.page(conversation.id, () =>
        ChatsPage(this.#state, conversation.id),
      );
    }
  }

  private syncPages(): void {
    this.registerConversations();
    const active = this.#state.activeId.value;
    const key =
      active !== '' && this.#state.conversationById(active) !== undefined
        ? active
        : '';
    if (this.#pages.currentPage !== key) this.#pages.select(key);
  }
}

export function ChatContent(state: ChatState): ChatContentComponent {
  return new ChatContentComponent(state);
}
