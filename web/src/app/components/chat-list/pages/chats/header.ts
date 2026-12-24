import {
  ColumnComponent,
  Dropdown,
  Row,
  IconButton,
  Input,
  Modal,
  Text,
  type InputComponent,
  type ModalComponent,
} from '@/core/index.js';
import {
  CreateGroupDialog,
  JoinGroupDialog,
  JoinPublicGroupDialog,
} from '@/app/components/group-dialogs.js';
import type { ChatState } from '@/app/state.js';
import { reportError } from '@/app/report-error.js';

export class ChatListHeaderComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #search: InputComponent;
  #modal: ModalComponent | undefined;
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
      .attr('data-testid', 'chat-plus');

    const menu = Dropdown()
      .trigger(plus)
      .rotateTrigger(45)
      .menuAlign('right')
      .width(36)
      .min_width(36)
      .shrink(0)
      .item('新建群聊', 'create-group')
      .item('加入公开群聊', 'join-public')
      .item('使用邀请码加入', 'join-invite')
      .item('刷新群聊', 'refresh');
    menu.attr('data-testid', 'chat-menu');
    menu.onChange((value) => {
      menu.value = '';
      if (value === 'create-group') this.openCreateGroup();
      else if (value === 'join-public') this.openJoinPublicGroup();
      else if (value === 'join-invite') this.openJoinGroup();
      else if (value === 'refresh') void this.refreshGroups();
    });

    const actions = Row(search, menu).alignItems('center');

    const title = Text('聊天')
      .color('var(--xw-text)')
      .fontSize(16)
      .fontWeight(650)
      .attr('data-testid', 'chat-list-title');

    this.addChild(title);
    this.addChild(actions);
  }

  protected override onMount(): void {
    this.#unsubscribe = this.#state.query.subscribe(() => this.sync());
    this.sync();
  }

  protected override onUnmount(): void {
    this.disposeModal();
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  protected override onDispose(): void {
    this.disposeModal();
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  private sync(): void {
    if (this.#search.value !== this.#state.query.value)
      this.#search.value = this.#state.query.value;
  }

  private async refreshGroups(): Promise<void> {
    const result = await this.#state.refreshGroups();
    if (!result.ok) reportError('group-refresh', result.error);
  }

  private openCreateGroup(): void {
    this.disposeModal();
    const dialog = CreateGroupDialog(this.#state, () => {
      this.#modal?.close();
    });
    this.#modal = Modal(dialog)
      .panelWidth(420)
      .panelHeight(520);
  }

  private openJoinPublicGroup(): void {
    this.disposeModal();
    const dialog = JoinPublicGroupDialog(this.#state, () => {
      this.#modal?.close();
    });
    this.#modal = Modal(dialog)
      .panelWidth(420)
      .panelHeight(360);
  }

  private openJoinGroup(): void {
    this.disposeModal();
    const dialog = JoinGroupDialog(this.#state, () => {
      this.#modal?.close();
    });
    this.#modal = Modal(dialog)
      .panelWidth(420)
      .panelHeight(430);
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
