import { ColumnComponent, Row } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import { AppIconButton } from './app-icon-button.js';
import {
  ConversationList,
  type ConversationListComponent,
} from './conversation-list.js';
import { SearchField, type SearchFieldComponent } from './search-field.js';

/** 左侧会话栏：顶部搜索 + 新建群，下面是会话列表。 */
export class SidebarComponent extends ColumnComponent {
  readonly #search: SearchFieldComponent;
  readonly #conversationList: ConversationListComponent;
  #onNewGroup: (() => void) | null = null;

  constructor(store: ChatStore) {
    super();
    this.className('xw-sidebar')
      .attr('data-testid', 'sidebar')
      .attr('id', 'xw-sidebar')
      .attr('role', 'complementary')
      .attr('aria-label', '会话栏');

    let search!: SearchFieldComponent;
    let conversationList!: ConversationListComponent;

    this.buildChildren(() => {
      const top = Row({ space: 8 }, () => {
        search = SearchField('搜索会话');
        search.onQuery((query) => {
          store.setQuery(query);
        });

        const addGroup = AppIconButton('plus', '新建群');
        addGroup
          .className('xw-add-group-button')
          .attr('data-testid', 'new-group-button');
        addGroup.onClick(() => {
          this.#onNewGroup?.();
        });
      });
      top.className('xw-sidebar-top');

      conversationList = ConversationList(store);
    });

    this.#search = search;
    this.#conversationList = conversationList;
  }

  /** 添加会话选中监听；重复调用会替换上一个监听。 */
  onConversationSelect(listener: () => void): this {
    this.#conversationList.onSelect(listener);
    return this;
  }

  /** 添加新建群监听；重复调用会替换上一个监听。 */
  onNewGroup(listener: () => void): this {
    this.#onNewGroup = listener;
    return this;
  }

  clearSearch(): void {
    this.#search.clear();
  }
}

export function Sidebar(store: ChatStore): SidebarComponent {
  const sidebar = new SidebarComponent(store);
  registerChild(sidebar);
  return sidebar;
}
