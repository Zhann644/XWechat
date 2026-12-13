import {
  Button,
  Column,
  Row,
  RowComponent,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatMessage } from '../model/index.js';
import { Avatar } from './avatar.js';

/**
 * 单条消息元件：只依赖消息数据，不依赖 store，方便在后续消息列表、
 * 搜索结果或通知预览里复用。
 */
export class MessageItemComponent extends RowComponent {
  readonly message: ChatMessage;
  #onRetry: (() => void) | null = null;

  constructor(message: ChatMessage) {
    super({ space: 9 });
    this.message = message;
    this.className('xw-message')
      .attr('data-testid', 'message-item')
      .style('align-items', 'flex-start');

    if (message.mine) {
      this.className('is-mine').style('flex-direction', 'row-reverse');
    }
    if (message.status === 'sending') {
      this.className('is-sending');
    } else if (message.status === 'failed') {
      this.className('is-failed');
    }

    this.buildChildren(() => {
      Avatar(message.initials, 'sm');

      const body = Column(() => {
        const author = Text(message.mine ? '我' : message.authorName);
        author.className('xw-message-author');

        const bubble = Text(message.text);
        bubble
          .className('xw-bubble')
          .attr('data-testid', 'message-bubble');

        const time = Text(message.time);
        time.className('xw-message-time');

        if (message.status !== 'sent') {
          const status = Row({ space: 8 }, () => {
            const label = Text(
              message.status === 'sending' ? '发送中…' : '发送失败',
            );
            label.className('xw-message-status');

            if (message.status === 'failed') {
              const retry = Button('重试');
              retry.className('xw-message-retry');
              retry.onClick(() => {
                this.#onRetry?.();
              });
            }
          });
          status.className('xw-message-status-row');
        }
      });
      body.className('xw-message-body');
    });
  }

  onRetry(listener: () => void): this {
    this.#onRetry = listener;
    return this;
  }
}

export function MessageItem(
  message: ChatMessage,
): MessageItemComponent {
  const item = new MessageItemComponent(message);
  registerChild(item);
  return item;
}
