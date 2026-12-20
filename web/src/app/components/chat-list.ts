import {
  Column,
  ColumnComponent,
  Input,
  Row,
  Text,
  type Component,
} from '@/core/index.js';
import { Avatar } from '@/app/components/avatar.js';
import type { ChatState } from '@/app/state.js';

export class ChatListComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #list: ColumnComponent;
  readonly #items: Component[] = [];
  readonly #unsubscribers: Array<() => void> = [];

  constructor(state: ChatState) {
    super();
    this.#state = state;
    this.width(300)
      .flex('0 0 300px')
      .height('100%')
      .borderRight('1px solid var(--xw-border)')
      .background('var(--xw-panel)');

    const search = Input()
      .placeholder('搜索会话')
      .height(34)
      .padding('0 10px')
      .borderRadius(10)
      .fontSize(12);
    search.attr('data-testid', 'chat-search');
    search.onInput(() => {
      state.query.value = search.value;
    });

    const title = Text('消息')
      .color('var(--xw-text)')
      .fontSize(16)
      .fontWeight(650);
    const head = Column(title, search)
      .shrink(0)
      .gap(10)
      .padding('16px 14px 10px');

    const list = Column()
      .flex(1)
      .min_height(0)
      .gap(2)
      .padding('0 8px 12px')
      .overflowY('auto')
      .scrollbar();
    this.#list = list;

    this.addChild(head);
    this.addChild(list);

    this.#unsubscribers.push(
      state.query.subscribe(() => this.render()),
      state.activeId.subscribe(() => this.render()),
      state.conversations.subscribe(() => this.render()),
    );
    this.render();
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) unsubscribe();
    this.#unsubscribers.length = 0;
    this.disposeItems();
  }

  private render(): void {
    this.disposeItems();
    this.#list.element.replaceChildren();

    const conversations = this.#state.visibleConversations;
    if (conversations.length === 0) {
      const empty = Text('没有匹配的会话')
        .padding('24px 8px')
        .color('var(--xw-text-faint)')
        .fontSize(11.5)
        .textAlign('center');
      empty.mount(this.#list.element);
      this.#items.push(empty);
      return;
    }

    for (const conversation of conversations) {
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

      const item = Row(Avatar(conversation.initials), body, time)
        .gap(10)
        .padding(10)
        .borderRadius(10)
        .cursor('pointer');
      item.attr('data-testid', 'chat-item').attr('data-id', conversation.id);

      const active = conversation.id === this.#state.activeId.value;
      item.background(active ? 'var(--xw-active)' : 'transparent');
      item.on('mouseenter', () => item.background('var(--xw-hover)'));
      item.on('mouseleave', () =>
        item.background(active ? 'var(--xw-active)' : 'transparent'),
      );
      item.on('click', () => this.#state.select(conversation.id));
      item.mount(this.#list.element);
      this.#items.push(item);
    }
  }

  private disposeItems(): void {
    for (const item of this.#items) item.dispose();
    this.#items.length = 0;
  }
}

export function ChatList(state: ChatState): ChatListComponent {
  return new ChatListComponent(state);
}
