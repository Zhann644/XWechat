import {
  ColumnComponent,
  Row,
  IconButton,
  Input,
  Text,
} from '@/core/index.js';
import type { ChatState } from '@/app/state.js';

export class ChatListHeaderComponent extends ColumnComponent {
  readonly #unsubscribe: () => void;

  constructor(state: ChatState) {
    super();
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

    this.#unsubscribe = state.query.subscribe(() => {
      if (search.value !== state.query.value)
        search.value = state.query.value;
    });
  }

  protected override onDispose(): void {
    this.#unsubscribe();
  }
}

export function ChatListHeader(
  state: ChatState,
): ChatListHeaderComponent {
  return new ChatListHeaderComponent(state);
}
