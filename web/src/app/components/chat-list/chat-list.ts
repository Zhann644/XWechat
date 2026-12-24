import {
  ColumnComponent,
  Empty,
  Pages,
  type PagesComponent,
} from '@/core/index.js';
import { ChatsPage } from '@/app/components/chat-list/pages/chats/chats.js';
import type { ChatContentComponent } from '@/app/components/chat-content/chat-content.js';
import type { ChatState } from '@/app/state.js';

export type ChatListPage = 'chats' | 'contacts' | 'plugins';

export class ChatListComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #content: ChatContentComponent;
  readonly #pages: PagesComponent;
  readonly #unsubscribers: Array<() => void> = [];

  constructor(state: ChatState, content: ChatContentComponent) {
    super();
    this.#state = state;
    this.#content = content;
    this.width(300)
      .flex('0 0 300px')
      .height('100%')
      .borderRight('1px solid var(--xw-border)')
      .background('var(--xw-panel)');

    const pages = Pages();
    pages.page('chats', () => ChatsPage(state));
    pages.page('contacts', () => Empty());
    pages.page('plugins', () => Empty());
    this.#pages = pages;
    this.addChild(pages);
    this.#content.page(this.#state.activeId.value);
  }

  protected override onMount(): void {
    if (this.#unsubscribers.length > 0) return;
    this.#unsubscribers.push(
      this.#state.activeId.subscribe(() => {
        this.#content.page(this.#state.activeId.value);
      }),
    );
    this.#content.page(this.#state.activeId.value);
  }

  get currentPage(): ChatListPage {
    return this.#pages.currentPage as ChatListPage;
  }

  subscribePage(listener: (page: ChatListPage) => void): () => void {
    return this.#pages.subscribePage((page) => {
      listener(page as ChatListPage);
    });
  }

  page(page: ChatListPage): this {
    if (this.#pages.currentPage === page) return this;
    if (page === 'chats') this.#state.query.value = '';
    this.#pages.select(page);
    return this;
  }

  protected override onUnmount(): void {
    this.disposeSubscriptions();
  }

  protected override onDispose(): void {
    this.disposeSubscriptions();
  }

  private disposeSubscriptions(): void {
    for (const unsubscribe of this.#unsubscribers) unsubscribe();
    this.#unsubscribers.length = 0;
  }
}

export function ChatList(
  state: ChatState,
  content: ChatContentComponent,
): ChatListComponent {
  return new ChatListComponent(state, content);
}
