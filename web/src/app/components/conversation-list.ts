import { ColumnComponent, Text, type Component } from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { ChatStore } from '../store.js';
import { ConversationItem } from './conversation-item.js';

/**
 * 群聊列表元件：自己订阅 store 并重建条目，外部监听“选中”事件。
 */
export class ConversationListComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #unsubscribers: Array<() => void> = [];
  #views: Component[] = [];
  #onSelect: (() => void) | null = null;

  constructor(store: ChatStore) {
    super({ space: 2 });
    this.#store = store;
    this.className('xw-conversation-list')
      .attr('data-testid', 'conversation-list')
      .attr('role', 'listbox')
      .attr('aria-label', '会话列表');

    this.#unsubscribers.push(
      store.query.subscribe(() => {
        this.render();
      }),
      store.activeId.subscribe(() => {
        this.render();
      }),
      store.conversations.subscribe(() => {
        this.render();
      }),
    );

    this.render();
  }

  /** 添加选中监听；重复调用会替换上一个监听。 */
  onSelect(listener: () => void): this {
    this.#onSelect = listener;
    return this;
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

      const conversations = this.#store.visibleConversations;
      if (conversations.length === 0) {
        const empty = Text('没有匹配的会话');
        empty
          .className('xw-list-empty')
          .attr('data-testid', 'list-empty');
        empty.mount(this.element);
        this.#views.push(empty);
        return;
      }

      for (const conversation of conversations) {
        const item = ConversationItem(
          conversation,
          this.#store.activeId.value === conversation.id,
        ).onSelect(() => {
          this.#store.select(conversation.id);
          this.#onSelect?.();
        });
        item.mount(this.element);
        this.#views.push(item);
      }
    });
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      view.dispose();
    }
    this.#views = [];
  }
}

export function ConversationList(
  store: ChatStore,
): ConversationListComponent {
  const list = new ConversationListComponent(store);
  registerChild(list);
  return list;
}
