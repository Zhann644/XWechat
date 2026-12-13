import {
  Column,
  Row,
  RowComponent,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import { Avatar } from './avatar.js';
import { Icon } from './icon.js';

/** 聊天区头部：当前群头像、群名、同步状态和成员数。 */
export class ChatHeaderComponent extends RowComponent {
  constructor(store: ChatStore) {
    super({ space: 12 });
    this.className('xw-chat-header').attr('data-testid', 'chat-header');

    this.buildChildren(() => {
      const identity = Row({ space: 10 }, () => {
        Avatar(
          () => store.activeConversation?.initials ?? '·',
          'lg',
        );

        const info = Column({ space: 0 }, () => {
          const title = Text(
            () => store.activeConversation?.name ?? '选择会话',
          );
          title
            .className('xw-chat-title')
            .attr('data-testid', 'chat-title');
        });
        info.className('xw-chat-title-group');
      });
      identity.className('xw-chat-identity');

      const members = Row({ space: 6 }, () => {
        Icon('users', 13);

        Text(() => {
          const active = store.activeConversation;
          return active === null ? '无会话' : `${active.members} 位成员`;
        }).className('xw-chat-member-label');
      });
      members
        .className('xw-chat-members')
        .attr('data-testid', 'chat-members');
    });
  }
}

export function ChatHeader(store: ChatStore): ChatHeaderComponent {
  const header = new ChatHeaderComponent(store);
  registerChild(header);
  return header;
}
