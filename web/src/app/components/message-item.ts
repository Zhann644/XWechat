import { Column, RowComponent, Text } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatMessage } from '../mock.js';
import { Avatar } from './avatar.js';

/**
 * 单条消息元件：只依赖消息数据，不依赖 store，方便在后续消息列表、
 * 搜索结果或通知预览里复用。
 */
export class MessageItemComponent extends RowComponent {
  readonly message: ChatMessage;

  constructor(message: ChatMessage) {
    super({ space: 9 });
    this.message = message;
    this.className('xw-message')
      .attr('data-testid', 'message-item')
      .style('align-items', 'flex-start');

    if (message.mine) {
      this.className('is-mine').style('flex-direction', 'row-reverse');
    }

    this.buildChildren(() => {
      Avatar(message.initials, 'sm');

      const body = Column({ space: 0 }, () => {
        const author = Text(message.mine ? '我' : message.authorName);
        author.className('xw-message-author');

        const bubble = Text(message.text);
        bubble
          .className('xw-bubble')
          .attr('data-testid', 'message-bubble');

        const time = Text(message.time);
        time.className('xw-message-time');
      });
      body.className('xw-message-body');
    });
  }
}

export function MessageItem(
  message: ChatMessage,
): MessageItemComponent {
  const item = new MessageItemComponent(message);
  registerChild(item);
  return item;
}
