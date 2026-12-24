import { Column, RowComponent, Text } from '@/core/index.js';
import { Avatar } from '@/app/components/avatar.js';
import type { ChatState, Conversation } from '@/app/state.js';

export class ChatListItemComponent extends RowComponent {
  constructor(state: ChatState, conversation: Conversation) {
    super();

    const body = Column(
      Text(conversation.name)
        .color('var(--xw-text)')
        .fontSize(12.5),
      Text(conversation.preview)
        .color('var(--xw-text-faint)')
        .fontSize(10.5)
        .ellipsis(),
    )
      .grow(1)
      .min_width(0)
      .gap(3);

    const time = Text(conversation.time)
      .color('var(--xw-text-faint)')
      .fontSize(9.5)
      .shrink(0)
      .alignSelf('flex-start');

    this.addChild(Avatar(conversation.initials));
    this.addChild(body);
    this.addChild(time);

    this.gap(10).padding(10).borderRadius(10).cursor('pointer');
    this.attr('data-testid', 'chat-item').attr(
      'data-id',
      conversation.id,
    );

    const active = conversation.id === state.activeId.value;
    this.background(active ? 'var(--xw-active)' : 'transparent');
    this.on('mouseenter', () =>
      this.background(active ? 'var(--xw-active)' : 'var(--xw-hover)'),
    );
    this.on('mouseleave', () =>
      this.background(active ? 'var(--xw-active)' : 'transparent'),
    );
    this.on('click', () => state.select(conversation.id));
  }
}

export function ChatListItem(
  state: ChatState,
  conversation: Conversation,
): ChatListItemComponent {
  return new ChatListItemComponent(state, conversation);
}
