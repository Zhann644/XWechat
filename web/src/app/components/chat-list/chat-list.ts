import {
  Column,
  ColumnComponent,
  Signal,
  type Component,
} from '@/core/index.js';
import { ChatsPage } from '@/app/components/chat-list/pages/chats/chats.js';
import type { ChatContentComponent } from '@/app/components/chat-content/chat-content.js';
import type { ChatState } from '@/app/state.js';

export type ChatListPage = 'chats' | 'contacts' | 'plugins';

export class ChatListComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #content: ChatContentComponent;
  readonly #host: ColumnComponent;
  readonly #views: Component[] = [];
  readonly #unsubscribers: Array<() => void> = [];
  readonly #page = new Signal<ChatListPage>('chats');

  constructor(state: ChatState, content: ChatContentComponent) {
    super();
    this.#state = state;
    this.#content = content;
    this.width(300)
      .flex('0 0 300px')
      .height('100%')
      .borderRight('1px solid var(--xw-border)')
      .background('var(--xw-panel)');

    const host = Column().flex(1).min_height(0);
    this.#host = host;
    this.addChild(host);
    this.#unsubscribers.push(
      this.#page.subscribe(() => this.renderPage()),
      this.#state.activeId.subscribe(() => {
        this.#content.page(this.#state.activeId.value);
      }),
    );
    this.renderPage();
    this.#content.page(this.#state.activeId.value);
  }

  get currentPage(): ChatListPage {
    return this.#page.value;
  }

  subscribePage(listener: (page: ChatListPage) => void): () => void {
    return this.#page.subscribe(listener);
  }

  page(page: ChatListPage): this {
    if (this.#page.value === page) return this;
    if (this.#page.value === 'chats') this.#state.query.value = '';
    this.#page.value = page;
    return this;
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) unsubscribe();
    this.#unsubscribers.length = 0;
    this.disposePage();
  }

  private renderPage(): void {
    this.disposePage();
    this.#host.element.replaceChildren();

    if (this.#page.value !== 'chats') return;
    const view = ChatsPage(this.#state);
    view.mount(this.#host.element);
    this.#views.push(view);
  }

  private disposePage(): void {
    for (const view of this.#views) view.dispose();
    this.#views.length = 0;
  }
}

export function ChatList(
  state: ChatState,
  content: ChatContentComponent,
): ChatListComponent {
  return new ChatListComponent(state, content);
}
