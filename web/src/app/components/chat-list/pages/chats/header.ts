import {
  ColumnComponent,
  Row,
  IconButton,
  Input,
  Menu,
  MenuItem,
  Modal,
  Text,
  type IconButtonComponent,
  type InputComponent,
  type MenuComponent,
  type ModalComponent,
} from '@/core/index.js';
import {
  CreateGroupDialog,
  JoinGroupDialog,
} from '@/app/components/group-dialogs.js';
import type { ChatState } from '@/app/state.js';

export class ChatListHeaderComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #search: InputComponent;
  readonly #plus: IconButtonComponent;
  readonly #menu: MenuComponent;
  #modal: ModalComponent | undefined;
  #menuOpen = false;
  #unsubscribe: (() => void) | undefined;

  constructor(state: ChatState) {
    super();
    this.#state = state;
    this.shrink(0).gap(10).padding('16px 14px 10px');

    const search = Input()
      .placeholder('搜索会话')
      .height(34)
      .padding('0 10px')
      .borderRadius(17)
      .fontSize(12)
      .attr('data-testid', 'chat-search');
    search.value = state.query.value;
    search.onInput(() => {
      state.query.value = search.value;
    });
    this.#search = search;

    const plus = IconButton('plus', '更多')
      .variant('primary')
      .size(36)
      .iconSize(24)
      .borderRadius('50%')
      .style('transition', 'transform 220ms var(--xw-ease)')
      .style('transform', 'rotate(0deg)')
      .attr('aria-haspopup', 'menu')
      .attr('aria-expanded', false)
      .attr('data-testid', 'chat-plus');
    plus.onClick(() => this.toggleMenu());
    this.#plus = plus;

    const menu = Menu(
      MenuItem('新建群聊').onClick(() => {
        this.closeMenu();
        this.openCreateGroup();
      }),
      MenuItem('加入群聊').onClick(() => {
        this.closeMenu();
        this.openJoinGroup();
      }),
      MenuItem('刷新群聊').onClick(() => {
        this.closeMenu();
        void this.#state.refreshGroups();
      }),
    )
      .position('absolute')
      .top(42)
      .right(0)
      .display('none')
      .attr('data-testid', 'chat-menu');
    this.#menu = menu;

    const actions = Row(search, plus, menu)
      .position('relative')
      .alignItems('center');

    const title = Text('聊天')
      .color('var(--xw-text)')
      .fontSize(16)
      .fontWeight(650)
      .attr('data-testid', 'chat-list-title');

    this.addChild(title);
    this.addChild(actions);
    this.listen(document, 'click', (event) => {
      if (!this.#menuOpen) return;
      const target = event.target as Node;
      if (
        !this.#plus.element.contains(target) &&
        !this.#menu.element.contains(target)
      )
        this.closeMenu();
    });
    this.listen(document, 'keydown', (event) => {
      if (this.#menuOpen && (event as KeyboardEvent).key === 'Escape')
        this.closeMenu();
    });
  }

  protected override onMount(): void {
    this.#unsubscribe = this.#state.query.subscribe(() => this.sync());
    this.sync();
  }

  protected override onUnmount(): void {
    this.closeMenu();
    this.disposeModal();
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  protected override onDispose(): void {
    this.closeMenu();
    this.disposeModal();
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  private sync(): void {
    if (this.#search.value !== this.#state.query.value)
      this.#search.value = this.#state.query.value;
  }

  private toggleMenu(): void {
    if (this.#menuOpen) this.closeMenu();
    else this.openMenu();
  }

  private openMenu(): void {
    if (this.#menuOpen) return;
    this.#menuOpen = true;
    this.#menu.display('flex');
    this.#plus
      .style('transform', 'rotate(45deg)')
      .attr('aria-expanded', true);
  }

  private closeMenu(): void {
    if (!this.#menuOpen) return;
    this.#menuOpen = false;
    this.#menu.display('none');
    this.#plus
      .style('transform', 'rotate(0deg)')
      .attr('aria-expanded', false);
  }

  private openCreateGroup(): void {
    this.disposeModal();
    const dialog = CreateGroupDialog(this.#state, () => {
      this.#modal?.close();
    });
    this.#modal = Modal(dialog)
      .panelWidth(420)
      .panelHeight(300);
  }

  private openJoinGroup(): void {
    this.disposeModal();
    const dialog = JoinGroupDialog(this.#state, () => {
      this.#modal?.close();
    });
    this.#modal = Modal(dialog)
      .panelWidth(420)
      .panelHeight(380);
  }

  private disposeModal(): void {
    this.#modal?.dispose();
    this.#modal = undefined;
  }
}

export function ChatListHeader(
  state: ChatState,
): ChatListHeaderComponent {
  return new ChatListHeaderComponent(state);
}
