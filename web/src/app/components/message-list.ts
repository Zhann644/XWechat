import { ColumnComponent, Text, type Component } from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { ChatStore } from '../store.js';
import { EmptyState } from './empty-state.js';
import { MessageItem } from './message-item.js';

/**
 * 消息列表元件：订阅当前会话的消息页，处理加载、错误、空态和条目。
 */
export class MessageListComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #unsubscribers: Array<() => void> = [];
  #views: Component[] = [];
  #onEmptyAction: (() => void) | null = null;
  #canCompose = true;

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
      store.messagesByConversation.subscribe(() => {
        this.render();
      }),
    );

    this.render();
  }

  /** 添加空状态操作监听；重复调用会替换上一个监听。 */
  setCanCompose(can: boolean): this {
    if (this.#canCompose === can) {
      return this;
    }
    this.#canCompose = can;
    this.render();
    return this;
  }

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
      const state = this.#store.activeMessageState;
      const isEmpty =
        conversation === null ||
        (state.status === 'ready' && state.messages.length === 0);
      this.toggleClass(
        'is-empty',
        conversation === null || state.messages.length === 0,
      );

      if (conversation === null) {
        const empty = EmptyState({
          title: '选择一个会话',
          description: '从左侧会话列表中选择一个群聊，开始聊天。',
        });
        empty.mount(this.element);
        this.#views.push(empty);
        return;
      }

      if (
        state.status === 'idle' ||
        (state.status === 'loading' && state.messages.length === 0)
      ) {
        const loading = Text('正在加载消息…');
        loading
          .className('xw-messages-state')
          .attr('data-testid', 'messages-loading');
        loading.mount(this.element);
        this.#views.push(loading);
        return;
      }

      if (state.status === 'error' && state.messages.length === 0) {
        const empty = EmptyState({
          title: '消息加载失败',
          description: state.error ?? '请稍后重试。',
          actionLabel: '重新加载',
        });
        empty.onAction(() => {
          void this.#store.loadMessages(conversation.id);
        });
        empty.mount(this.element);
        this.#views.push(empty);
        return;
      }

      if (isEmpty) {
        const empty = EmptyState({
          title: '还没有消息',
          description: '在下方输入框发送第一条消息，开启这段对话。',
          ...(this.#canCompose
            ? { actionLabel: '发送第一条消息' }
            : {}),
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

      for (const message of state.messages) {
        const clientId = message.clientId;
        const item = MessageItem(message).onRetry(() => {
          if (clientId !== undefined) {
            void this.#store.retryMessage(clientId);
          }
        });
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
