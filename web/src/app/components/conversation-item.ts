import { Column, RowComponent, Text } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ConversationSummary } from '../model/index.js';
import { Avatar } from './avatar.js';
import { Badge } from './badge.js';

/** 一条会话：头像、名称、预览、时间和未读数。 */
export class ConversationItemComponent extends RowComponent {
  readonly conversation: ConversationSummary;
  #onSelect: (() => void) | null = null;

  constructor(conversation: ConversationSummary, active: boolean) {
    super({ space: 10 });
    this.conversation = conversation;
    this.className('xw-conversation')
      .attr('data-testid', 'conversation-item')
      .attr('role', 'option')
      .attr('aria-selected', String(active))
      .attr('tabindex', '0')
      .attr(
        'aria-label',
        conversation.unreadCount > 0
          ? `${conversation.name}，${conversation.unreadCount} 条未读`
          : conversation.name,
      );

    if (active) {
      this.className('is-active');
    }

    this.buildChildren(() => {
      Avatar(conversation.initials);

      const body = Column(() => {
        const name = Text(conversation.name);
        name.className('xw-conversation-name');

        const previewText = Text(conversation.preview);
        previewText.className('xw-conversation-preview');
      });
      body.className('xw-conversation-body');

      const meta = Column(() => {
        const time = Text(conversation.time);
        time.className('xw-conversation-time');

        if (conversation.unreadCount > 0) {
          Badge(String(conversation.unreadCount));
        }
      });
      meta.className('xw-conversation-meta');
    });

    this.on('click', () => {
      this.#onSelect?.();
    });
    this.on('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.#onSelect?.();
      }
    });
  }

  /** 添加选中监听；重复调用会替换上一个监听。 */
  onSelect(listener: () => void): this {
    this.#onSelect = listener;
    return this;
  }
}

export function ConversationItem(
  conversation: ConversationSummary,
  active: boolean,
): ConversationItemComponent {
  const item = new ConversationItemComponent(conversation, active);
  registerChild(item);
  return item;
}
