import {
  ColumnComponent,
  Pages,
  type PagesComponent,
} from '@/core/index.js';
import { ChatsPage } from '@/app/components/chat-content/pages/chats/chats.js';
import type { ChatState } from '@/app/state.js';

export type ChatContentPage = string;

export class ChatContentComponent extends ColumnComponent {
  readonly #pages: PagesComponent;

  constructor(state: ChatState) {
    super();
    this.flex(1)
      .min_width(0)
      .height('100%')
      .background('var(--xw-bg)');

    const pages = Pages().leave('up').enter('up');
    for (const conversation of state.conversations.value)
      pages.page(conversation.id, () =>
        ChatsPage(state, conversation.id),
      );
    pages.select(state.activeId.value);
    this.#pages = pages;
    this.addChild(pages);
  }

  get currentPage(): ChatContentPage {
    return this.#pages.currentPage as ChatContentPage;
  }

  page(page: ChatContentPage): this {
    if (this.#pages.currentPage === page) return this;
    this.#pages.select(page);
    return this;
  }
}

export function ChatContent(state: ChatState): ChatContentComponent {
  return new ChatContentComponent(state);
}
