import { ColumnComponent, Text, type Component } from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { ChatStore } from '../store.js';
import { EmptyState } from './empty-state.js';
import { MessageItem } from './message-item.js';

/**
 * 消息列表元件：订阅当前会话，负责空状态、日期分隔和消息条目重建。
 */
export class MessageListComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #unsubscribers: Array<() => void> = [];
  #views: Component[] = [];
  #onEmptyAction: (() => void) | null = null;

  constructor(store: ChatStore) {
    super();
    this.#store = store;
    this.className('xw-messages')
      .attr('data-testid', 'messages')
      .attr('role', 'log')
      .attr('aria-live', 'polite')
      .attr('aria-label', '消息记录');

    this.#unsubscribers.push(
      store.activeId.subscribe(() => {
        this.render();
      }),
      store.conversations.subscribe(() => {
        this.render();
      }),
    );

    this.render();
  }

  /** 添加空状态操作监听；重复调用会替换上一个监听。 */
  onEmptyAction(listener: () => void): this {
    this.#onEmptyAction = listener;
    return this;
  }

  scrollToBottom(): void {
    this.element.scrollTop = this.element.scrollHeight;
  }

  protected override onMount(): void {
    this.scrollToBottom();
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
    this.disposeViews();
  }

  private render(): void {
    withoutParent(() => {
      this.disposeViews();

      const conversation = this.#store.activeConversation;
      const isEmpty =
        conversation === null || conversation.messages.length === 0;
      this.toggleClass('is-empty', isEmpty);

      if (isEmpty) {
        const empty = EmptyState({
          title: conversation === null ? '选择一个会话' : '还没有消息',
          description:
            conversation === null
              ? '从左侧会话列表中选择一个群聊，开始聊天。'
              : '在下方输入框发送第一条消息，开启这段对话。',
          ...(conversation === null
            ? {}
            : { actionLabel: '发送第一条消息' }),
        });
        empty.onAction(() => {
          this.#onEmptyAction?.();
        });
        empty.mount(this.element);
        this.#views.push(empty);
        return;
      }

      const day = Text('今天');
      day.className('xw-day-divider');
      day.mount(this.element);
      this.#views.push(day);

      for (const message of conversation.messages) {
        const item = MessageItem(message);
        item.mount(this.element);
        this.#views.push(item);
      }

      this.scrollToBottom();
    });
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      view.dispose();
    }
    this.#views = [];
  }
}

export function MessageList(store: ChatStore): MessageListComponent {
  const list = new MessageListComponent(store);
  registerChild(list);
  return list;
}
