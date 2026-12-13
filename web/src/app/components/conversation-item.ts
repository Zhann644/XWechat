import { Column, RowComponent, Text } from '../../index.js';
import { registerChild } from '../../component.js';
import type { Conversation } from '../mock.js';
import { Avatar } from './avatar.js';
import { Badge } from './badge.js';

/** 一条会话：头像、名称、预览、时间和未读数。 */
export class ConversationItemComponent extends RowComponent {
  readonly conversation: Conversation;
  #onSelect: (() => void) | null = null;

  constructor(conversation: Conversation, active: boolean) {
    super({ space: 10 });
    this.conversation = conversation;
    this.className('xw-conversation')
      .attr('data-testid', 'conversation-item')
      .attr('role', 'option')
      .attr('aria-selected', String(active))
      .attr('tabindex', '0')
      .attr(
        'aria-label',
        conversation.unread > 0
          ? `${conversation.name}，${conversation.unread} 条未读`
          : conversation.name,
      );

    if (active) {
      this.className('is-active');
    }

    const latest = conversation.messages.at(-1);
    const preview =
      latest === undefined
        ? '还没有消息'
        : latest.mine
          ? `我：${latest.text}`
          : latest.text;

    this.buildChildren(() => {
      Avatar(conversation.initials);

      const body = Column({ space: 0 }, () => {
        const name = Text(conversation.name);
        name.className('xw-conversation-name');

        const previewText = Text(preview);
        previewText.className('xw-conversation-preview');
      });
      body.className('xw-conversation-body');

      const meta = Column({ space: 0 }, () => {
        const time = Text(conversation.time);
        time.className('xw-conversation-time');

        if (conversation.unread > 0) {
          Badge(String(conversation.unread));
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
  conversation: Conversation,
  active: boolean,
): ConversationItemComponent {
  const item = new ConversationItemComponent(conversation, active);
  registerChild(item);
  return item;
}
