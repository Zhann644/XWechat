import { Column, RowComponent, Text } from '@/core/index.js';
import { Avatar } from '@/app/components/avatar.js';
import type { ChatMessage } from '@/app/state.js';

export class MessageItemComponent extends RowComponent {
  constructor(message: ChatMessage) {
    super();
    this.alignItems('flex-start').gap(9);
    if (message.mine) this.flexDirection('row-reverse');

    const author = Text(message.author)
      .color('var(--xw-text-faint)')
      .fontSize(10);

    const bubble = Text(message.text)
      .padding('8px 11px')
      .border('1px solid var(--xw-border)')
      .borderRadius(12)
      .background('var(--xw-panel)')
      .color('var(--xw-text)')
      .fontSize(12.5)
      .lineHeight(1.55)
      .whiteSpace('pre-wrap');
    bubble.attr('data-testid', 'message-bubble');

    if (message.mine)
      bubble
        .border('1px solid transparent')
        .background('var(--xw-primary)')
        .color('var(--xw-primary-text)');

    const body = Column(author, bubble)
      .max_width('min(70%, 560px)')
      .gap(4);
    if (message.mine) body.alignItems('flex-end');

    this.addChild(Avatar(message.initials, true));
    this.addChild(body);
  }
}

export function MessageItem(message: ChatMessage): MessageItemComponent {
  return new MessageItemComponent(message);
}
