import { ColumnComponent, IconButtonComponent } from '@/core/index.js';
import { SidebarIcon } from './sidebar-icon.js';
import {
  ChatListComponent,
  type ChatListPage,
} from '@/app/components/chat-list/chat-list.js';

type SidebarNavMeta = {
  readonly comp: IconButtonComponent;
  readonly page: ChatListPage;
};

export class SidebarNavComponent extends ColumnComponent {
  readonly #nav: SidebarNavMeta[];
  readonly #chatlist: ChatListComponent;
  #unsubscribe: (() => void) | undefined;

  constructor(chatlist: ChatListComponent) {
    super();
    const nav: SidebarNavMeta[] = [
      { comp: SidebarIcon('message', '聊天'), page: 'chats' },
      { comp: SidebarIcon('users', '通讯录'), page: 'contacts' },
      { comp: SidebarIcon('plugin', '插件'), page: 'plugins' },
    ];
    this.#nav = nav;
    this.#chatlist = chatlist;

    nav.forEach((meta) => {
      meta.comp.onClick(() => chatlist.page(meta.page));
    });

    this.sync(chatlist.currentPage);
    nav.forEach((meta) => this.addChild(meta.comp));

    this.gap(8).alignItems('center');
  }

  protected override onMount(): void {
    this.#unsubscribe = this.#chatlist.subscribePage((page) =>
      this.sync(page),
    );
    this.sync(this.#chatlist.currentPage);
  }

  protected override onUnmount(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  protected override onDispose(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  private sync(page: ChatListPage): void {
    for (const meta of this.#nav)
      meta.comp.variant(meta.page === page ? 'selected' : 'ghost');
  }
}

export function SidebarNav(
  chatlist: ChatListComponent,
): SidebarNavComponent {
  return new SidebarNavComponent(chatlist);
}
