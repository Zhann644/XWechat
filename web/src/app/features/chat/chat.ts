import {
  Button,
  Column,
  ColumnComponent,
  Row,
  RowComponent,
  Text,
  TextArea,
  type Component,
  type TextAreaComponent,
} from '../../../core/index.js';
import { registerChild, withoutParent } from '../../../core/component.js';
import { registerStyle } from '../../../core/style.js';
import type { ChatMessage, ConversationSummary } from '../../model/index.js';
import type { SessionStore } from '../../stores/session.js';
import type { ChatStore } from '../../stores/chat.js';
import {
  Avatar, Badge, EmptyState, Icon, IconButton,
} from '../../ui/primitives.js';
import { SearchField, type SearchFieldComponent } from '../../ui/controls.js';
import { ActionMenu } from '../../ui/action-menu.js';

registerStyle('chat-list', `
  .xw-sidebar { width: 288px; flex: 0 0 288px; min-height: 0; border-right: 1px solid var(--xw-border); background: var(--xw-panel); }
  .xw-sidebar-top { flex: 0 0 auto; gap: 8px; padding: 12px 10px 10px; }
  .xw-sidebar-add { width: 36px; height: 36px; flex: 0 0 36px; border-radius: 999px; background: var(--xw-primary); color: var(--xw-primary-text); }
  .xw-sidebar-add:hover { background: var(--xw-primary); color: var(--xw-primary-text); }
  .xw-conversation-list { flex: 1 1 auto; min-height: 0; gap: 2px; padding: 0 8px 10px; overflow-y: auto; }
  .xw-conversation { gap: 10px; padding: 10px; border: 1px solid transparent; border-radius: 12px; cursor: pointer; }
  .xw-conversation:hover { background: var(--xw-hover); }
  .xw-conversation.is-active { border-color: var(--xw-border); background: var(--xw-active); }
  .xw-conversation-body { flex: 1 1 auto; min-width: 0; gap: 3px; }
  .xw-conversation-name { color: var(--xw-text); font-size: 12.5px; }
  .xw-conversation-preview { overflow: hidden; color: var(--xw-text-faint); font-size: 10.5px; text-overflow: ellipsis; white-space: nowrap; }
  .xw-conversation-meta { align-items: flex-end; gap: 5px; flex: 0 0 auto; }
  .xw-conversation-time { color: var(--xw-text-faint); font-size: 9.5px; }
  .xw-list-empty { padding: 28px 12px; color: var(--xw-text-faint); font-size: 11.5px; text-align: center; }
`);

export class ConversationItemComponent extends RowComponent {
  #onSelect: (() => void) | null = null;
  constructor(conversation: ConversationSummary, active: boolean) {
    super({ space: 10 });
    this.className('xw-conversation').attr('role', 'option').attr('tabindex', '0').attr('aria-selected', String(active)).attr('data-testid', 'conversation-item');
    if (active) this.className('is-active');
    this.buildChildren(() => {
      Avatar(conversation.initials);
      const body = Column({ space: 3 }, () => {
        Text(conversation.name).className('xw-conversation-name');
        Text(conversation.preview).className('xw-conversation-preview');
      });
      body.className('xw-conversation-body');
      const meta = Column({ space: 2 }, () => {
        Text(conversation.time).className('xw-conversation-time');
        if (conversation.unreadCount > 0) Badge(String(conversation.unreadCount));
      });
      meta.className('xw-conversation-meta');
    });
    this.on('click', () => this.#onSelect?.());
    this.on('keydown', (event) => { const key = event as KeyboardEvent; if (key.key === 'Enter' || key.key === ' ') { event.preventDefault(); this.#onSelect?.(); } });
  }
  onSelect(listener: () => void): this { this.#onSelect = listener; return this; }
}
export function ConversationItem(conversation: ConversationSummary, active: boolean): ConversationItemComponent {
  const item = new ConversationItemComponent(conversation, active);
  registerChild(item);
  return item;
}

export class ConversationListComponent extends ColumnComponent {
  readonly #chat: ChatStore;
  readonly #unsubscribers: Array<() => void> = [];
  readonly #views: Component[] = [];
  constructor(chat: ChatStore) {
    super({ space: 2 });
    this.#chat = chat;
    this.className('xw-conversation-list').attr('role', 'listbox').attr('aria-label', '会话列表');
    this.#unsubscribers.push(
      chat.query.subscribe(() => this.render()),
      chat.activeId.subscribe(() => this.render()),
      chat.conversations.subscribe(() => this.render()),
      chat.listState.subscribe(() => this.render()),
    );
    this.render();
  }
  protected override onDispose(): void { for (const unsubscribe of this.#unsubscribers) unsubscribe(); this.unsubscribers(); }
  private render(): void {
    withoutParent(() => {
      this.disposeViews();
      const state = this.#chat.listState.value;
      if (state.status === 'idle' || state.status === 'loading') {
        const loading = Text('正在加载会话…'); loading.className('xw-list-empty').mount(this.element); this.#views.push(loading); return;
      }
      if (state.status === 'error') {
        const view = Column({ space: 8 }, () => {
          Text('会话列表加载失败').className('xw-list-empty');
          const retry = Button('重试'); retry.className('xw-editor-button xw-editor-secondary'); retry.onClick(() => { void this.#chat.refresh(); });
        });
        view.mount(this.element); this.#views.push(view); return;
      }
      const items = this.#chat.visibleConversations;
      if (items.length === 0) {
        const empty = Text(this.#chat.query.value.trim() === '' ? '还没有群聊' : '没有匹配的会话');
        empty.className('xw-list-empty').attr('data-testid', 'list-empty').mount(this.element); this.#views.push(empty); return;
      }
      for (const conversation of items) {
        const item = ConversationItem(conversation, this.#chat.activeId.value === conversation.id).onSelect(() => { void this.#chat.select(conversation.id); });
        item.mount(this.element); this.#views.push(item);
      }
    });
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views.length = 0; }
  private unsubscribers(): void { for (const unsubscribe of this.#unsubscribers) unsubscribe(); this.#unsubscribers.length = 0; }
}
export function ConversationList(chat: ChatStore): ConversationListComponent {
  const list = new ConversationListComponent(chat);
  registerChild(list);
  return list;
}

export class SidebarComponent extends ColumnComponent {
  readonly #search: SearchFieldComponent;
  #onNewGroup: (() => void) | null = null;
  #onJoinGroup: (() => void) | null = null;
  constructor(chat: ChatStore) {
    super();
    this.className('xw-sidebar').attr('data-testid', 'sidebar');
    let search!: SearchFieldComponent;
    this.buildChildren(() => {
      const top = Row({ space: 8 }, () => {
        search = SearchField('搜索会话');
        search.onQuery((value) => chat.setQuery(value));
        ActionMenu({
          icon: 'plus', label: '新建或加入群聊', className: 'xw-sidebar-add', testId: 'sidebar-add',
          items: [
            { id: 'join', label: '加入群聊', icon: 'users', onSelect: () => this.#onJoinGroup?.() },
            { id: 'create', label: '新建群聊', icon: 'plus', onSelect: () => this.#onNewGroup?.() },
          ],
        });
      });
      top.className('xw-sidebar-top');
      ConversationList(chat);
    });
    this.#search = search;
  }
  onNewGroup(listener: () => void): this { this.#onNewGroup = listener; return this; }
  onJoinGroup(listener: () => void): this { this.#onJoinGroup = listener; return this; }
  clearSearch(): void { this.#search.clear(); }
}
export function Sidebar(chat: ChatStore): SidebarComponent {
  const sidebar = new SidebarComponent(chat);
  registerChild(sidebar);
  return sidebar;
}

registerStyle('chat-panel', `
  .xw-chat { flex: 1 1 auto; min-width: 0; min-height: 0; background: var(--xw-bg); }
  .xw-chat-header { flex: 0 0 66px; height: 66px; gap: 12px; padding: 0 20px; border-bottom: 1px solid var(--xw-border); }
  .xw-chat-identity { min-width: 0; margin-right: auto; }
  .xw-chat-title { color: var(--xw-text); font-size: 14px; font-weight: 600; }
  .xw-chat-members { gap: 6px; color: var(--xw-text-faint); font-size: 10.5px; }
  .xw-chat-info { width: 32px; height: 32px; }
  .xw-connection-banner { flex: 0 0 auto; gap: 8px; padding: 8px 20px; border-bottom: 1px solid var(--xw-border); background: var(--xw-elevated); color: var(--xw-text-muted); font-size: 11px; }
  .xw-connection-label { color: var(--xw-text); font-weight: 600; }
  .xw-connection-detail { flex: 1; color: var(--xw-text-faint); }
  .xw-connection-retry { height: 24px; padding: 0 9px; border: 1px solid var(--xw-border-strong); border-radius: 7px; color: var(--xw-text); font-size: 10.5px; }
  .xw-messages { flex: 1 1 auto; min-height: 0; gap: 16px; padding: 24px 24px 12px; overflow-y: auto; }
  .xw-messages.is-empty { justify-content: center; }
  .xw-day-divider { align-self: center; color: var(--xw-text-faint); font-size: 10px; }
  .xw-message { align-items: flex-start; gap: 9px; }
  .xw-message.is-mine { flex-direction: row-reverse; }
  .xw-message-body { max-width: min(70%, 560px); gap: 5px; }
  .xw-message.is-mine .xw-message-body { align-items: flex-end; }
  .xw-message-author { color: var(--xw-text-faint); font-size: 10px; }
  .xw-bubble { padding: 8px 11px; border: 1px solid var(--xw-border); border-radius: 12px; background: var(--xw-panel); color: var(--xw-text); font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; }
  .xw-message.is-mine .xw-bubble { border-color: transparent; background: var(--xw-primary); color: var(--xw-primary-text); }
  .xw-message.is-sending .xw-bubble { opacity: .6; }
  .xw-message.is-failed .xw-bubble { border-color: var(--xw-danger); }
  .xw-message-time { color: var(--xw-text-faint); font-size: 9.5px; }
  .xw-message-status { color: var(--xw-text-faint); font-size: 9.5px; }
  .xw-composer { flex: 0 0 auto; padding: 12px 18px 16px; }
  .xw-composer-box { flex: 1 1 auto; min-width: 0; padding: 3px; border: 1px solid var(--xw-border-strong); border-radius: 22px; background: var(--xw-input); }
  .xw-composer-input { min-height: 38px; max-height: 160px; padding: 8px 10px 8px 14px; border: 0; border-radius: 20px; background: transparent; font-size: 12.5px; line-height: 1.5; resize: none; overflow-y: hidden; }
  .xw-composer-input:disabled { cursor: not-allowed; }
  .xw-send { width: 34px; height: 34px; flex: 0 0 34px; border-radius: 999px; background: var(--xw-primary); color: var(--xw-primary-text); }
  .xw-send:disabled { opacity: .3; }
`);

export class ChatHeaderComponent extends RowComponent {
  readonly #info: ReturnType<typeof IconButton>;
  constructor(chat: ChatStore, onInfo: () => void) {
    super({ space: 12 });
    this.className('xw-chat-header');
    let info!: ReturnType<typeof IconButton>;
    this.buildChildren(() => {
      const identity = Row({ space: 10 }, () => {
        Avatar(() => chat.activeConversation?.initials ?? '·', 'lg');
        Text(() => chat.activeConversation?.name ?? '选择会话').className('xw-chat-title');
      });
      identity.className('xw-chat-identity');
      Row({ space: 6 }, () => {
        Icon('users', 13);
        Text(() => chat.activeConversation === null ? '无会话' : `${chat.activeConversation.memberCount} 位成员`).className('xw-chat-members');
      });
      info = IconButton('info', '群信息');
      info.className('xw-chat-info');
      info.onClick(() => onInfo());
    });
    this.#info = info;
    this.#info.buttonElement.disabled = chat.activeConversation === null;
    chat.activeId.subscribe(() => { this.#info.buttonElement.disabled = chat.activeConversation === null; });
  }
}
export function ChatHeader(chat: ChatStore, onInfo: () => void): ChatHeaderComponent {
  const header = new ChatHeaderComponent(chat, onInfo);
  registerChild(header);
  return header;
}

export class ConnectionBannerComponent extends RowComponent {
  #unsubscribe: () => void;
  constructor(session: SessionStore) {
    super({ space: 8 });
    this.className('xw-connection-banner');
    let retry!: ReturnType<typeof Button>;
    this.buildChildren(() => {
      Text(() => {
        const labels: Record<string, string> = { offline: '已断开', connecting: '连接中', online: '已连接', reconnecting: '重新连接中', degraded: '连接不稳定' };
        return labels[session.connection.value.status] ?? '';
      }).className('xw-connection-label');
      Text(() => session.connection.value.detail ?? '').className('xw-connection-detail');
      retry = Button('重试');
      retry.className('xw-connection-retry');
      retry.onClick(() => { void session.reconnect(); });
    });
    const apply = (): void => {
      const online = session.connection.value.status === 'online';
      this.style('display', online ? 'none' : 'flex');
      retry.style('display', session.connection.value.status === 'connecting' ? 'none' : 'inline-flex');
    };
    this.#unsubscribe = session.connection.subscribe(apply);
    apply();
  }
  protected override onDispose(): void { this.#unsubscribe(); }
}
export function ConnectionBanner(session: SessionStore): ConnectionBannerComponent {
  const banner = new ConnectionBannerComponent(session);
  registerChild(banner);
  return banner;
}

export class MessageItemComponent extends RowComponent {
  constructor(message: ChatMessage) {
    super({ space: 9 });
    this.className('xw-message').attr('data-testid', 'message-item');
    if (message.mine) this.className('is-mine');
    if (message.status === 'sending') this.className('is-sending');
    if (message.status === 'failed') this.className('is-failed');
    this.buildChildren(() => {
      Avatar(message.initials, 'sm');
      const body = Column({ space: 4 }, () => {
        Text(message.mine ? '我' : message.authorName).className('xw-message-author');
        Text(message.text).className('xw-bubble').attr('data-testid', 'message-bubble');
        Text(message.status === 'sending' ? '发送中…' : message.status === 'failed' ? '发送失败' : message.time).className(message.status === 'sending' || message.status === 'failed' ? 'xw-message-status' : 'xw-message-time');
      });
      body.className('xw-message-body');
    });
  }
}
export function MessageItem(message: ChatMessage): MessageItemComponent {
  const item = new MessageItemComponent(message);
  registerChild(item);
  return item;
}

export class MessageListComponent extends ColumnComponent {
  readonly #chat: ChatStore;
  #onEmptyAction: (() => void) | null = null;
  readonly #unsubscribers: Array<() => void> = [];
  #views: Component[] = [];
  constructor(chat: ChatStore) {
    super();
    this.#chat = chat;
    this.className('xw-messages').attr('role', 'log').attr('aria-live', 'polite');
    this.#unsubscribers.push(chat.activeId.subscribe(() => this.render()), chat.messages.subscribe(() => this.render()));
    this.render();
  }
  onEmptyAction(listener: () => void): this { this.#onEmptyAction = listener; return this; }
  scrollToBottom(): void { this.element.scrollTop = this.element.scrollHeight; }
  protected override onMount(): void { this.scrollToBottom(); }
  protected override onDispose(): void { for (const unsubscribe of this.#unsubscribers) unsubscribe(); this.disposeViews(); }
  private render(): void {
    withoutParent(() => {
      this.disposeViews();
      const conversation = this.#chat.activeConversation;
      const state = this.#chat.activeState;
      this.toggleClass('is-empty', conversation === null || state.messages.length === 0);
      if (conversation === null) { this.mountEmpty('选择一个会话', '从左侧会话列表中选择一个群聊。'); return; }
      if (state.status === 'idle' || (state.status === 'loading' && state.messages.length === 0)) { const text = Text('正在加载消息…'); text.className('xw-list-empty'); text.mount(this.element); this.#views.push(text); return; }
      if (state.status === 'error' && state.messages.length === 0) { this.mountEmpty('消息加载失败', state.error ?? '请稍后重试。'); return; }
      if (state.messages.length === 0) { this.mountEmpty('还没有消息', '在下方输入框发送第一条消息。'); return; }
      const day = Text('今天'); day.className('xw-day-divider'); day.mount(this.element); this.#views.push(day);
      for (const message of state.messages) { const item = MessageItem(message); item.mount(this.element); this.#views.push(item); }
      this.scrollToBottom();
    });
  }
  private mountEmpty(title: string, description: string): void {
    const empty = EmptyState({ title, description });
    if (this.#onEmptyAction !== null && title === '还没有消息') empty.onAction(() => this.#onEmptyAction?.());
    empty.mount(this.element); this.#views.push(empty);
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views = []; }
}
export function MessageList(chat: ChatStore): MessageListComponent {
  const list = new MessageListComponent(chat);
  registerChild(list);
  return list;
}

export class ComposerComponent extends RowComponent {
  readonly #input: TextAreaComponent;
  readonly #button: ReturnType<typeof IconButton>;
  readonly #unsubscribe: () => void;
  #blocked: string | null = null;
  #onSend: ((text: string) => void) | null = null;
  constructor(chat: ChatStore) {
    super({ space: 8 });
    this.className('xw-composer');
    let input!: TextAreaComponent;
    let button!: ReturnType<typeof IconButton>;
    this.buildChildren(() => {
      const box = Row({ space: 0 }, () => {
        input = TextArea({ placeholder: '输入消息', rows: 1 });
        input.className('xw-composer-input').attr('aria-label', '输入消息');
        button = IconButton('arrow-up', '发送');
        button.className('xw-send');
      });
      box.className('xw-composer-box');
    });
    this.#input = input;
    this.#button = button;
    this.#unsubscribe = chat.messages.subscribe(() => this.sync());
    input.onInput(() => { this.resize(); this.sync(); });
    input.on('keydown', (event) => { const key = event as KeyboardEvent; if (key.key === 'Enter' && !key.shiftKey && !key.isComposing) { event.preventDefault(); this.send(); } });
    button.onClick(() => this.send());
    this.sync();
  }
  protected override onDispose(): void { this.#unsubscribe(); }
  protected override onMount(): void { this.resize(); }
  setBlocked(reason: string | null): this { if (this.#blocked === reason) return this; this.#blocked = reason; this.#input.textAreaElement.disabled = reason !== null; this.#input.textAreaElement.placeholder = reason ?? '输入消息'; this.sync(); return this; }
  onSend(listener: (text: string) => void): this { this.#onSend = listener; return this; }
  focus(): void { if (this.#blocked === null) this.#input.textAreaElement.focus(); }
  private resize(): void { const el = this.#input.textAreaElement; el.style.height = 'auto'; el.style.height = `${Math.min(Math.max(el.scrollHeight + 2, 38), 160)}px`; el.style.overflowY = el.scrollHeight + 2 > 160 ? 'auto' : 'hidden'; }
  private sync(): void { this.#button.buttonElement.disabled = this.#blocked !== null || this.#input.value.trim() === ''; }
  private send(): void { if (this.#blocked !== null) return; const text = this.#input.value.trim(); if (text === '' || this.#onSend === null) return; this.#onSend(text); this.#input.value = ''; this.sync(); this.resize(); this.focus(); }
}
export function Composer(chat: ChatStore): ComposerComponent {
  const composer = new ComposerComponent(chat);
  registerChild(composer);
  return composer;
}

export class ChatPanelComponent extends ColumnComponent {
  readonly #composer: ComposerComponent;
  readonly #unsubscribers: Array<() => void> = [];
  constructor(session: SessionStore, chat: ChatStore, onInfo: () => void) {
    super();
    this.className('xw-chat').attr('data-testid', 'chat');
    let composer!: ComposerComponent;
    let messages!: MessageListComponent;
    this.buildChildren(() => {
      ChatHeader(chat, onInfo);
      ConnectionBanner(session);
      messages = MessageList(chat);
      composer = Composer(chat);
    });
    this.#composer = composer;
    composer.onSend((text) => { void chat.sendMessage(text); });
    messages.onEmptyAction(() => composer.focus());
    const sync = (): void => { this.#composer.setBlocked(chat.blockedReason); };
    this.#unsubscribers.push(session.auth.subscribe(sync), session.connection.subscribe(sync), chat.activeId.subscribe(sync), chat.messages.subscribe(sync));
    sync();
  }
  focusComposer(): void { this.#composer.focus(); }
  protected override onDispose(): void { for (const unsubscribe of this.#unsubscribers) unsubscribe(); }
}
export function ChatPanel(session: SessionStore, chat: ChatStore, onInfo: () => void): ChatPanelComponent {
  const panel = new ChatPanelComponent(session, chat, onInfo);
  registerChild(panel);
  return panel;
}
