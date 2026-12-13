import { RowComponent } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import type { UiStore } from '../store/ui-store.js';
import type { ModuleId } from '../model/index.js';
import { EmptyState } from './empty-state.js';
import { Sidebar } from './sidebar.js';
import { ChatPanel, type ChatPanelComponent } from './chat-panel.js';

/**
 * 模块宿主：chats 显示会话栏 + 聊天区，contacts/plugins 暂时显示占位壳。
 */
export class ModuleHostComponent extends RowComponent {
  readonly #sidebar: ReturnType<typeof Sidebar>;
  readonly #chatPanel: ChatPanelComponent;
  readonly #contacts: ReturnType<typeof EmptyState>;
  readonly #plugins: ReturnType<typeof EmptyState>;
  readonly #unsubscribers: Array<() => void> = [];

  #onConversationSelect: (() => void) | null = null;
  #onNewGroup: (() => void) | null = null;
  #onGroupInfo: (() => void) | null = null;

  constructor(store: ChatStore, ui: UiStore) {
    super();
    this.className('xw-module-host')
      .attr('data-testid', 'module-host')
      .style('align-items', 'stretch');

    let sidebar!: ReturnType<typeof Sidebar>;
    let chatPanel!: ChatPanelComponent;
    let contacts!: ReturnType<typeof EmptyState>;
    let plugins!: ReturnType<typeof EmptyState>;

    this.buildChildren(() => {
      sidebar = Sidebar(store);
      chatPanel = ChatPanel(store);

      contacts = EmptyState({
        icon: 'users',
        title: '通讯录',
        description: '联系人列表会显示在这里。',
      });
      contacts.attr('data-testid', 'module-contacts');

      plugins = EmptyState({
        icon: 'plugin',
        title: '插件',
        description: '插件列表会显示在这里。',
      });
      plugins.attr('data-testid', 'module-plugins');
    });

    this.#sidebar = sidebar;
    this.#chatPanel = chatPanel;
    this.#contacts = contacts;
    this.#plugins = plugins;

    sidebar.onConversationSelect(() => {
      this.#onConversationSelect?.();
    });
    sidebar.onNewGroup(() => {
      this.#onNewGroup?.();
    });
    chatPanel.onGroupInfo(() => {
      this.#onGroupInfo?.();
    });

    const apply = (module: ModuleId): void => {
      this.setModule(module);
    };
    this.#unsubscribers.push(ui.activeModule.subscribe(apply));
    apply(ui.activeModule.value);
  }

  onConversationSelect(listener: () => void): this {
    this.#onConversationSelect = listener;
    return this;
  }

  onNewGroup(listener: () => void): this {
    this.#onNewGroup = listener;
    return this;
  }

  onGroupInfo(listener: () => void): this {
    this.#onGroupInfo = listener;
    return this;
  }

  focusComposer(): void {
    this.#chatPanel.focusComposer();
  }

  focusGroupInfo(): void {
    this.#chatPanel.focusGroupInfo();
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
  }

  private setModule(module: ModuleId): void {
    const chats = module === 'chats';
    this.#sidebar.style('display', chats ? 'flex' : 'none');
    this.#chatPanel.style('display', chats ? 'flex' : 'none');
    this.#contacts.style(
      'display',
      module === 'contacts' ? 'flex' : 'none',
    );
    this.#plugins.style(
      'display',
      module === 'plugins' ? 'flex' : 'none',
    );
  }
}

export function ModuleHost(
  store: ChatStore,
  ui: UiStore,
): ModuleHostComponent {
  const host = new ModuleHostComponent(store, ui);
  registerChild(host);
  return host;
}
