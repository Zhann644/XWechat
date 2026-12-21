import { Column, RowComponent, Text } from '@/core/index.js';
import { Avatar } from '@/app/components/avatar.js';
import type { ChatState } from '@/app/state.js';

export class ChatHeaderComponent extends RowComponent {
  constructor(state: ChatState, id: string) {
    super();
    this.flex('0 0 64px')
      .height(64)
      .gap(10)
      .padding('0 20px')
      .borderBottom('1px solid var(--xw-border)');

    const title = Text(
      () => state.conversationById(id)?.name ?? '选择一个会话',
    )
      .color('var(--xw-text)')
      .fontSize(14)
      .fontWeight(600);
    title.attr('data-testid', 'chat-title');

    const subtitle = Text(() => {
      const conversation = state.conversationById(id);
      return conversation === undefined
        ? ''
        : `${conversation.memberCount} 位成员`;
    })
      .color('var(--xw-text-faint)')
      .fontSize(10.5);

    const heading = Column(title, subtitle).min_width(0).gap(2);

    this.addChild(
      Avatar(() => state.conversationById(id)?.initials ?? '?'),
    );
    this.addChild(heading);
  }
}

export function ChatHeader(
  state: ChatState,
  id: string,
): ChatHeaderComponent {
  return new ChatHeaderComponent(state, id);
}
