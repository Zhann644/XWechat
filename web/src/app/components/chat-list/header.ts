import { Column, Input, Text } from '@/core/index.js';
import type { ChatState } from '@/app/state.js';

export function ChatListHeader(state: ChatState) {
  const search = Input()
    .placeholder('搜索会话')
    .height(34)
    .padding('0 10px')
    .borderRadius(10)
    .fontSize(12)
    .attr('data-testid', 'chat-search');
  search.onInput(() => {
    state.query.value = search.value;
  });

  const title = Text('消息')
    .color('var(--xw-text)')
    .fontSize(16)
    .fontWeight(650);

  return Column(title, search)
    .shrink(0)
    .gap(10)
    .padding('16px 14px 10px');
}
