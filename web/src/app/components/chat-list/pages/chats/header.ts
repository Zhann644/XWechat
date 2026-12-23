import {
  ColumnComponent,
  Row,
  IconButton,
  Input,
  Text,
  type InputComponent,
} from '@/core/index.js';
import type { ChatState } from '@/app/state.js';

export class ChatListHeaderComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #search: InputComponent;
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
      .borderRadius('50%');

    const title = Text('聊天')
      .color('var(--xw-text)')
      .fontSize(16)
      .fontWeight(650)
      .attr('data-testid', 'chat-list-title');

    this.addChild(title);
    this.addChild(Row(search, plus));
  }

  protected override onMount(): void {
    this.#unsubscribe = this.#state.query.subscribe(() => this.sync());
    this.sync();
  }

  protected override onUnmount(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  protected override onDispose(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  private sync(): void {
    if (this.#search.value !== this.#state.query.value)
      this.#search.value = this.#state.query.value;
  }
}

export function ChatListHeader(
  state: ChatState,
): ChatListHeaderComponent {
  return new ChatListHeaderComponent(state);
}
