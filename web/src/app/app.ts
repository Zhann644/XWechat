import {
  Button,
  Column,
  FontWeight,
  Input,
  Row,
  Text,
  type ButtonComponent,
  type ColumnComponent,
  type Component,
  type InputComponent,
  type RowComponent,
} from '../index.js';
import { Signal } from '../signal.js';
import { createIcon, iconSvg, type IconName } from './icons.js';
import type { ChatMessage, Conversation } from './mock.js';
import {
  ChatStore,
  CONNECTION_LABELS,
  CONNECTION_TITLES,
  type ConnectionPhase,
} from './store.js';

/** createApp() 返回的句柄；测试和 main.ts 只依赖这一层。 */
export interface AppHandle {
  readonly component: ColumnComponent;
  readonly store: ChatStore;
  readonly element: HTMLElement;
  mount(target: HTMLElement): AppHandle;
  dispose(): void;
}

export interface AppOptions {
  /** 允许测试注入独立 store；不传时使用本地 mock 数据。 */
  readonly store?: ChatStore;
}

const ICON_BUTTON_SIZE = 18;

function decorate<T extends Component>(
  component: T,
  className: string,
  testId?: string,
): T {
  const tokens = className.split(/\s+/).filter((token) => token !== '');
  component.element.classList.add(...tokens);
  if (testId !== undefined) {
    component.element.setAttribute('data-testid', testId);
  }
  return component;
}

function fillIconButton(
  button: ButtonComponent,
  name: IconName,
  label: string,
): void {
  button.element.innerHTML = iconSvg(name, ICON_BUTTON_SIZE);
  button.element.setAttribute('aria-label', label);
  button.element.title = label;
}

/**
 * 构建 XWechat Web 第一版界面壳。
 *
 * 只使用现有的 Component / Column / Row / Text / Button / Input / Signal；
 * 动态列表在数据变化时重建对应的小块，Static 部分只创建一次。
 */
export function createApp(options: AppOptions = {}): AppHandle {
  const store = options.store ?? new ChatStore();

  let menuButton!: ButtonComponent;
  let settingsButton!: ButtonComponent;
  let statusDot!: RowComponent;
  let statusRow!: RowComponent;
  let searchInput!: InputComponent;
  let listContainer!: ColumnComponent;
  let messagesContainer!: ColumnComponent;
  let composerInput!: InputComponent;
  let sendButton!: ButtonComponent;
  let settingsPanel!: ColumnComponent;
  let drawerBackdrop!: ColumnComponent;

  let settingsOpen = false;
  let drawerOpen = false;
  let disposed = false;

  let conversationViews: Component[] = [];
  let messageViews: Component[] = [];
  const unsubscribers: Array<() => void> = [];

  const root = Column(() => {
    /* ---------------- 顶部栏 ---------------- */
    const topbar = Row({ space: 12 }, () => {
      menuButton = Button('');
      fillIconButton(menuButton, 'menu', '打开会话列表');
      decorate(menuButton, 'xw-icon-button xw-menu-button', 'menu-button');
      menuButton.element.setAttribute('aria-expanded', 'false');
      menuButton.element.setAttribute('aria-controls', 'xw-sidebar');
      menuButton.onClick(() => {
        setDrawerOpen(!drawerOpen);
      });

      const brand = Row({ space: 10 }, () => {
        const mark = Row();
        decorate(mark, 'xw-brand-mark');
        mark.element.append(createIcon('chat', 16));

        const brandName = Text('XWechat')
          .fontSize(15)
          .fontWeight(FontWeight.SemiBold);
        decorate(brandName, 'xw-brand-name');

        statusRow = Row({ space: 6 }, () => {
          statusDot = Row();
          decorate(statusDot, 'xw-status-dot');

          const label = Text(
            () => CONNECTION_LABELS[store.connection.value],
          );
          decorate(label, 'xw-status-label', 'status-label');
        });
        decorate(statusRow, 'xw-status', 'status');
        statusRow.element.setAttribute('role', 'status');
        statusRow.element.setAttribute('aria-live', 'polite');
      });
      decorate(brand, 'xw-brand', 'brand');

      const actions = Row({ space: 8 }, () => {
        settingsButton = Button('');
        fillIconButton(settingsButton, 'gear', '打开设置');
        decorate(settingsButton, 'xw-icon-button', 'settings-button');
        settingsButton.element.setAttribute('aria-haspopup', 'dialog');
        settingsButton.element.setAttribute('aria-expanded', 'false');
        settingsButton.onClick(() => {
          setSettingsOpen(!settingsOpen);
        });

        const newGroupButton = Button('');
        decorate(newGroupButton, 'xw-primary-button', 'new-group-button');
        newGroupButton.element.innerHTML = `${iconSvg('plus', 15)}<span>新建群</span>`;
        newGroupButton.onClick(() => {
          searchInput.value = '';
          store.createGroup();
          closeDrawer();
          composerInput.inputElement.focus();
        });
      });
      decorate(actions, 'xw-topbar-actions');
    });
    decorate(topbar, 'xw-topbar', 'topbar');
    topbar.element.setAttribute('role', 'banner');

    /* ---------------- 内容面板 ---------------- */
    const workspace = Row({ space: 0 }, () => {
      const backdrop = Column();
      drawerBackdrop = backdrop;
      decorate(backdrop, 'xw-drawer-backdrop', 'drawer-backdrop');
      backdrop.element.setAttribute('aria-hidden', 'true');
      backdrop.on('click', () => {
        closeDrawer();
      });

      const sidebar = Column(() => {
        const head = Row({ space: 8 }, () => {
          const title = Text('会话')
            .fontSize(12)
            .fontWeight(FontWeight.SemiBold);
          decorate(title, 'xw-section-title');

          const count = Text(() =>
            String(store.visibleConversations.length),
          );
          decorate(count, 'xw-count-badge', 'conversation-count');
        });
        decorate(head, 'xw-sidebar-head');

        const search = Row({ space: 0 }, () => {
          const icon = Row();
          decorate(icon, 'xw-search-icon');
          icon.element.append(createIcon('search', 15));

          searchInput = Input({ placeholder: '搜索会话' });
          decorate(searchInput, 'xw-search-input', 'search-input');
          searchInput.element.setAttribute('aria-label', '搜索会话');
        });
        decorate(search, 'xw-search', 'search');
        searchInput.onInput(() => {
          store.setQuery(searchInput.value);
        });

        listContainer = Column({ space: 2 });
        decorate(listContainer, 'xw-conversation-list', 'conversation-list');
        listContainer.element.setAttribute('role', 'listbox');
        listContainer.element.setAttribute('aria-label', '会话列表');

        const footer = Text('本地预览 · 数据仅保存在内存中');
        decorate(footer, 'xw-sidebar-footer');
      });
      decorate(sidebar, 'xw-sidebar', 'sidebar');
      sidebar.element.id = 'xw-sidebar';
      sidebar.element.setAttribute('role', 'complementary');
      sidebar.element.setAttribute('aria-label', '会话栏');

      const chat = Column(() => {
        const header = Row({ space: 12 }, () => {
          const identity = Row({ space: 10 }, () => {
            const avatar = Row({ space: 0 }, () => {
              const initials = Text(
                () => store.activeConversation?.initials ?? '·',
              );
              decorate(initials, 'xw-chat-avatar-text');
            });
            decorate(avatar, 'xw-avatar xw-avatar-lg');

            const info = Column(() => {
              const title = Text(
                () => store.activeConversation?.name ?? '选择会话',
              );
              decorate(title, 'xw-chat-title', 'chat-title');

              const subtitle = Text('本地预览 · 消息不会同步');
              decorate(subtitle, 'xw-chat-subtitle');
            });
            decorate(info, 'xw-chat-title-group');
          });
          decorate(identity, 'xw-chat-identity');

          const members = Row({ space: 6 }, () => {
            const icon = Row();
            decorate(icon, 'xw-icon');
            icon.element.append(createIcon('users', 13));

            const label = Text(() => {
              const active = store.activeConversation;
              return active === null ? '无会话' : `${active.members} 位成员`;
            });
            decorate(label, 'xw-chat-member-label');
          });
          decorate(members, 'xw-chat-members', 'chat-members');
        });
        decorate(header, 'xw-chat-header', 'chat-header');

        messagesContainer = Column();
        decorate(messagesContainer, 'xw-messages', 'messages');
        messagesContainer.element.setAttribute('role', 'log');
        messagesContainer.element.setAttribute('aria-live', 'polite');
        messagesContainer.element.setAttribute('aria-label', '消息记录');

        const composer = Row({ space: 10 }, () => {
          composerInput = Input({ placeholder: '输入消息，Enter 发送' });
          decorate(composerInput, 'xw-composer-input', 'composer-input');
          composerInput.element.setAttribute('aria-label', '输入消息');

          sendButton = Button('发送');
          decorate(sendButton, 'xw-send-button', 'send-button');
          sendButton.buttonElement.disabled = true;
        });
        decorate(composer, 'xw-composer', 'composer');
      });
      decorate(chat, 'xw-chat', 'chat');
      chat.element.setAttribute('role', 'region');
      chat.element.setAttribute('aria-label', '聊天区');
    });
    decorate(workspace, 'xw-workspace', 'workspace');
    workspace.element.style.alignItems = 'stretch';

    /* ---------------- 设置浮层 ---------------- */
    settingsPanel = Column(() => {
      const head = Row({ space: 8 }, () => {
        const title = Text('设置')
          .fontSize(12.5)
          .fontWeight(FontWeight.SemiBold);
        decorate(title, 'xw-settings-title');

        const close = Button('');
        fillIconButton(close, 'close', '关闭设置');
        decorate(close, 'xw-icon-button');
        close.onClick(() => {
          setSettingsOpen(false);
        });
      });
      decorate(head, 'xw-settings-head');

      const connection = Row({ space: 12 }, () => {
        const label = Text('连接状态');
        decorate(label, 'xw-settings-label');
        const value = Text(
          () => CONNECTION_LABELS[store.connection.value],
        );
        decorate(value, 'xw-settings-value');
      });
      decorate(connection, 'xw-settings-row');

      const source = Row({ space: 12 }, () => {
        const label = Text('数据源');
        decorate(label, 'xw-settings-label');
        const value = Text('本地 Mock');
        decorate(value, 'xw-settings-value');
      });
      decorate(source, 'xw-settings-row');

      const version = Row({ space: 12 }, () => {
        const label = Text('版本');
        decorate(label, 'xw-settings-label');
        const value = Text('0.1.0');
        decorate(value, 'xw-settings-value');
      });
      decorate(version, 'xw-settings-row');

      const note = Text('Gateway 接入与消息同步将在后续版本提供。');
      decorate(note, 'xw-settings-note');
    });
    decorate(settingsPanel, 'xw-settings-popover is-hidden', 'settings-panel');
    settingsPanel.element.setAttribute('role', 'dialog');
    settingsPanel.element.setAttribute('aria-label', '设置');
    settingsPanel.element.setAttribute('aria-hidden', 'true');
  });

  decorate(root, 'xw-app', 'app');

  // Column/Row 的 display 在组件内部以内联样式写入，隐藏浮层需要同步改内联样式。
  drawerBackdrop.element.style.display = 'none';
  settingsPanel.element.style.display = 'none';

  /* ---------------- 输入状态与发送 ---------------- */
  const draft = new Signal('');

  composerInput.onInput(() => {
    draft.value = composerInput.value;
  });
  composerInput.on('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendDraft();
    }
  });
  sendButton.onClick(() => {
    sendDraft();
  });

  /* ---------------- 视图渲染 ---------------- */
  unsubscribers.push(store.connection.subscribe(applyConnection));
  unsubscribers.push(draft.subscribe(syncSendButton));
  unsubscribers.push(store.query.subscribe(renderConversationList));
  unsubscribers.push(
    store.activeId.subscribe(() => {
      renderConversationList();
      renderMessages();
    }),
  );
  unsubscribers.push(
    store.conversations.subscribe(() => {
      renderConversationList();
      renderMessages();
    }),
  );

  applyConnection(store.connection.value);
  syncSendButton();
  renderConversationList();
  renderMessages();

  root.listen(document, 'click', (event) => {
    if (!settingsOpen) {
      return;
    }
    const target = event.target as Node | null;
    if (
      target !== null &&
      (settingsPanel.element.contains(target) ||
        settingsButton.element.contains(target))
    ) {
      return;
    }
    setSettingsOpen(false);
  });
  root.listen(document, 'keydown', (event) => {
    if ((event as KeyboardEvent).key !== 'Escape') {
      return;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
    }
    if (drawerOpen) {
      setDrawerOpen(false);
    }
  });

  const handle: AppHandle = {
    component: root,
    store,
    get element() {
      return root.element;
    },
    mount(target: HTMLElement) {
      root.mount(target);
      return this;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
      for (const view of conversationViews) {
        view.dispose();
      }
      conversationViews = [];
      for (const view of messageViews) {
        view.dispose();
      }
      messageViews = [];
      root.dispose();
    },
  };

  return handle;

  /* ---------------- 内部：状态与动作 ---------------- */

  function applyConnection(phase: ConnectionPhase): void {
    statusDot.element.setAttribute('data-status', phase);
    statusRow.element.title = CONNECTION_TITLES[phase];
  }

  function syncSendButton(): void {
    sendButton.buttonElement.disabled = draft.value.trim() === '';
  }

  function sendDraft(): void {
    const text = composerInput.value.trim();
    if (text === '') {
      return;
    }
    const outgoing = store.sendMessage(text);
    if (outgoing === null) {
      return;
    }
    composerInput.value = '';
    draft.value = '';
    syncSendButton();
    composerInput.inputElement.focus();
    messagesContainer.element.scrollTop = messagesContainer.element.scrollHeight;
  }

  function setSettingsOpen(open: boolean): void {
    settingsOpen = open;
    settingsPanel.element.classList.toggle('is-hidden', !open);
    settingsPanel.element.style.display = open ? 'flex' : 'none';
    settingsPanel.element.setAttribute('aria-hidden', String(!open));
    settingsButton.element.setAttribute('aria-expanded', String(open));
  }

  function setDrawerOpen(open: boolean): void {
    drawerOpen = open;
    root.element.classList.toggle('is-sidebar-open', open);
    drawerBackdrop.element.style.display = open ? 'block' : 'none';
    drawerBackdrop.element.setAttribute('aria-hidden', String(!open));
    menuButton.element.setAttribute('aria-expanded', String(open));
  }

  function closeDrawer(): void {
    if (drawerOpen) {
      setDrawerOpen(false);
    }
  }

  function renderConversationList(): void {
    for (const view of conversationViews) {
      view.dispose();
    }
    conversationViews = [];

    const conversations = store.visibleConversations;
    if (conversations.length === 0) {
      const empty = Text('没有匹配的会话');
      decorate(empty, 'xw-list-empty', 'list-empty');
      empty.mount(listContainer.element);
      conversationViews.push(empty);
      return;
    }

    for (const conversation of conversations) {
      const view = createConversationView(conversation);
      view.mount(listContainer.element);
      conversationViews.push(view);
    }
  }

  function createConversationView(conversation: Conversation): RowComponent {
    const active = store.activeId.value === conversation.id;
    const item = Row({ space: 10 }, () => {
      const avatar = Row();
      decorate(avatar, 'xw-avatar');
      avatar.element.textContent = conversation.initials;

      const body = Column(() => {
        const name = Text(conversation.name);
        decorate(name, 'xw-conversation-name');

        const latest = conversation.messages.at(-1);
        const previewText =
          latest === undefined
            ? '还没有消息'
            : latest.mine
              ? `我：${latest.text}`
              : latest.text;
        const preview = Text(previewText);
        decorate(preview, 'xw-conversation-preview');
      });
      decorate(body, 'xw-conversation-body');

      const meta = Column(() => {
        const time = Text(conversation.time);
        decorate(time, 'xw-conversation-time');

        if (conversation.unread > 0) {
          const badge = Text(String(conversation.unread));
          decorate(badge, 'xw-unread-badge');
        }
      });
      decorate(meta, 'xw-conversation-meta');
    });

    decorate(item, 'xw-conversation', 'conversation-item');
    if (active) {
      item.element.classList.add('is-active');
    }
    item.element.setAttribute('role', 'option');
    item.element.setAttribute('aria-selected', String(active));
    item.element.setAttribute('tabindex', '0');
    item.element.setAttribute(
      'aria-label',
      conversation.unread > 0
        ? `${conversation.name}，${conversation.unread} 条未读`
        : conversation.name,
    );

    item.on('click', () => {
      store.select(conversation.id);
      closeDrawer();
    });
    item.on('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        store.select(conversation.id);
        closeDrawer();
      }
    });

    return item;
  }

  function renderMessages(): void {
    for (const view of messageViews) {
      view.dispose();
    }
    messageViews = [];

    const conversation = store.activeConversation;
    const isEmpty =
      conversation === null || conversation.messages.length === 0;
    messagesContainer.element.classList.toggle('is-empty', isEmpty);

    if (isEmpty) {
      const empty = createEmptyState();
      empty.mount(messagesContainer.element);
      messageViews.push(empty);
      return;
    }

    const day = Text('今天');
    decorate(day, 'xw-day-divider');
    day.mount(messagesContainer.element);
    messageViews.push(day);

    for (const message of conversation.messages) {
      const view = createMessageView(message);
      view.mount(messagesContainer.element);
      messageViews.push(view);
    }

    messagesContainer.element.scrollTop = messagesContainer.element.scrollHeight;
  }

  function createMessageView(message: ChatMessage): RowComponent {
    const row = Row({ space: 9 }, () => {
      const avatar = Row();
      decorate(avatar, 'xw-avatar xw-avatar-sm');
      avatar.element.textContent = message.initials;

      const body = Column(() => {
        const author = Text(message.mine ? '我' : message.authorName);
        decorate(author, 'xw-message-author');

        const bubble = Text(message.text);
        decorate(bubble, 'xw-bubble', 'message-bubble');

        const time = Text(message.time);
        decorate(time, 'xw-message-time');
      });
      decorate(body, 'xw-message-body');
    });

    decorate(row, 'xw-message');
    if (message.mine) {
      row.element.classList.add('is-mine');
      // Row 组件默认写入了内联 flex-direction: row。
      row.element.style.flexDirection = 'row-reverse';
    }
    row.element.style.alignItems = 'flex-start';
    return row;
  }

  function createEmptyState(): ColumnComponent {
    const hasConversation = store.activeConversation !== null;
    const empty = Column(() => {
      const icon = Row();
      decorate(icon, 'xw-empty-icon');
      icon.element.append(createIcon('chat', 22));

      const title = Text(hasConversation ? '还没有消息' : '选择一个会话')
        .fontSize(14)
        .fontWeight(FontWeight.SemiBold);
      decorate(title, 'xw-empty-title');

      const desc = Text(
        hasConversation
          ? '在下方输入框发送第一条消息，开启这段对话。'
          : '从左侧会话列表中选择一个群聊，开始聊天。',
      );
      decorate(desc, 'xw-empty-desc');

      if (hasConversation) {
        const action = Button('发送第一条消息');
        decorate(action, 'xw-empty-action', 'empty-action');
        action.onClick(() => {
          composerInput.inputElement.focus();
        });
      }
    });
    decorate(empty, 'xw-empty', 'empty-state');
    return empty;
  }
}
