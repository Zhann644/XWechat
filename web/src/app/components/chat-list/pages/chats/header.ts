import {
  Column,
  Row,
  IconButton,
  Input,
  Text,
  type ColumnComponent,
} from '@/core/index.js';
import type { ChatState } from '@/app/state.js';

export function ChatListHeader(state: ChatState): ColumnComponent {
  const search = Input()
    .placeholder('搜索会话')
    .height(34)
    .padding('0 10px')
    .borderRadius(17)
    .fontSize(12)
    .attr('data-testid', 'chat-search')
    .onInput(() => {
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

  return Column(title, Row(search, plus))
    .shrink(0)
    .gap(10)
    .padding('16px 14px 10px');
}
