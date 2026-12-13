import {
  Column,
  Row,
  RowComponent,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import { AppIconButton } from './app-icon-button.js';
import { Avatar } from './avatar.js';
import { Icon } from './icon.js';

/** 聊天区头部：当前群头像、群名、成员数和群信息入口。 */
export class ChatHeaderComponent extends RowComponent {
  #onGroupInfo: (() => void) | null = null;
  readonly #infoButton: ReturnType<typeof AppIconButton>;
  readonly #unsubscribers: Array<() => void> = [];

  constructor(store: ChatStore) {
    super({ space: 12 });
    this.className('xw-chat-header').attr('data-testid', 'chat-header');

    let infoButton!: ReturnType<typeof AppIconButton>;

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
          return active === null
            ? '无会话'
            : `${active.memberCount} 位成员`;
        }).className('xw-chat-member-label');
      });
      members
        .className('xw-chat-members')
        .attr('data-testid', 'chat-members');

      infoButton = AppIconButton('info', '群信息');
      infoButton
        .className('xw-chat-info-button')
        .attr('data-testid', 'chat-info-button');
      infoButton.onClick(() => {
        this.#onGroupInfo?.();
      });
    });

    const syncInfo = (): void => {
      infoButton.buttonElement.disabled =
        store.activeConversation === null;
    };
    this.#infoButton = infoButton;
    this.#unsubscribers.push(
      store.activeId.subscribe(syncInfo),
      store.conversations.subscribe(syncInfo),
    );
    syncInfo();
  }

  onGroupInfo(listener: () => void): this {
    this.#onGroupInfo = listener;
    return this;
  }

  focusGroupInfo(): void {
    this.#infoButton.buttonElement.focus();
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
  }
}

export function ChatHeader(store: ChatStore): ChatHeaderComponent {
  const header = new ChatHeaderComponent(store);
  registerChild(header);
  return header;
}
