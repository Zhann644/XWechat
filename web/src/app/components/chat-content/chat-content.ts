import {
  Column,
  ColumnComponent,
  type Component,
} from '@/core/index.js';
import { ChatsPage } from '@/app/components/chat-content/pages/chats/chats.js';
import type { ChatState } from '@/app/state.js';

export type ChatContentPage = string;

export class ChatContentComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #host: ColumnComponent;
  readonly #views: Component[] = [];
  #page: ChatContentPage;

  constructor(state: ChatState) {
    super();
    this.#state = state;
    this.#page = state.activeId.value;
    this.flex(1)
      .min_width(0)
      .height('100%')
      .background('var(--xw-bg)');

    const host = Column().flex(1).min_height(0);
    this.#host = host;
    this.addChild(host);
    this.renderPage();
  }

  get currentPage(): ChatContentPage {
    return this.#page;
  }

  page(page: ChatContentPage): this {
    if (this.#page === page) return this;
    this.#page = page;
    this.renderPage();
    return this;
  }

  protected override onDispose(): void {
    this.disposePage();
  }

  private renderPage(): void {
    this.disposePage();
    this.#host.element.replaceChildren();

    const view = ChatsPage(this.#state);
    view.mount(this.#host.element);
    this.#views.push(view);
  }

  private disposePage(): void {
    for (const view of this.#views) view.dispose();
    this.#views.length = 0;
  }
}

export function ChatContent(state: ChatState): ChatContentComponent {
  return new ChatContentComponent(state);
}
