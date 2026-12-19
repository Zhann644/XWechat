import { Signal } from '@/core/signal.js';
import type {
  ChatMessage, ConversationListState, ConversationSummary, MessageViewState,
} from '@/app/model/index.js';
import type { ChatGateway, GatewayEvent } from '@/app/gateway/chat-gateway.js';
import type { SessionStore } from './session.js';

const EMPTY: MessageViewState = { status: 'idle', messages: [], error: null };

export class ChatStore {
  readonly conversations = new Signal<readonly ConversationSummary[]>([]);
  readonly activeId = new Signal<string | null>(null);
  readonly query = new Signal('');
  readonly listState = new Signal<ConversationListState>({ status: 'idle', error: null });
  readonly messages = new Signal<Readonly<Record<string, MessageViewState>>>({});
  readonly sendError = new Signal<string | null>(null);
  readonly #gateway: ChatGateway;
  readonly #session: SessionStore;
  readonly #unsubscribe: () => void;
  #sequence = 0;

  constructor(gateway: ChatGateway, session: SessionStore) {
    this.#gateway = gateway;
    this.#session = session;
    this.#unsubscribe = gateway.subscribe((event: GatewayEvent) => this.handle(event));
  }

  async initialize(): Promise<void> {
    await this.refresh();
    const first = this.conversations.value[0];
    if (first !== undefined) { this.activeId.value = first.id; await this.loadMessages(first.id); }
  }

  async refresh(): Promise<void> {
    this.listState.value = { status: 'loading', error: null };
    try {
      const items = await this.#gateway.listConversations();
      this.conversations.value = items;
      this.listState.value = { status: 'ready', error: null };
    } catch (error) { this.listState.value = { status: 'error', error: this.message(error) }; }
  }

  async select(id: string): Promise<void> {
    if (!this.conversations.value.some((item) => item.id === id)) return;
    this.activeId.value = id;
    await this.loadMessages(id);
    await this.#gateway.markRead(id);
    this.conversations.value = this.conversations.value.map((item) => item.id === id ? { ...item, unreadCount: 0 } : item);
  }

  async loadMessages(id: string): Promise<void> {
    const current = this.state(id);
    if (current.status === 'loading') return;
    if (current.status === 'ready') return;
    this.patch(id, { status: 'loading', messages: current.messages, error: null });
    try {
      const page = await this.#gateway.loadMessages(id);
      this.patch(id, { status: 'ready', messages: page.messages, error: null });
    } catch (error) { this.patch(id, { status: 'error', messages: current.messages, error: this.message(error) }); }
  }

  async sendMessage(text: string): Promise<ChatMessage | null> {
    this.sendError.value = null;
    const blocked = this.blockedReason;
    if (blocked !== null) { this.sendError.value = blocked; return null; }
    const conversation = this.activeConversation;
    const content = text.trim();
    if (conversation === null || content === '') return null;
    this.#sequence += 1;
    const clientId = `local-${this.#sequence}`;
    const optimistic: ChatMessage = {
      id: clientId, conversationId: conversation.id, authorId: 'me', authorName: '我',
      initials: '我', text: content, time: this.now(), mine: true, status: 'sending', clientId,
    };
    this.append(conversation.id, optimistic);
    this.patchConversation(conversation.id, { preview: `我：${content}`, time: optimistic.time, unreadCount: 0 });
    try {
      const sent = await this.#gateway.sendMessage({ conversationId: conversation.id, text: content, clientId });
      this.replace(conversation.id, clientId, { ...sent, status: 'sent', clientId });
      return sent;
    } catch (error) {
      this.replace(conversation.id, clientId, { ...optimistic, status: 'failed' });
      this.sendError.value = this.message(error);
      return null;
    }
  }

  async createGroup(name: string): Promise<ConversationSummary | null> {
    this.sendError.value = null;
    if (!this.#session.canWrite) { this.sendError.value = this.#session.writeBlockedReason; return null; }
    try {
      const group = await this.#gateway.createGroup(name);
      this.upsert(group);
      this.query.value = '';
      this.activeId.value = group.id;
      await this.loadMessages(group.id);
      return group;
    } catch (error) { this.sendError.value = this.message(error); return null; }
  }

  get activeConversation(): ConversationSummary | null {
    return this.conversations.value.find((item) => item.id === this.activeId.value) ?? null;
  }

  get visibleConversations(): readonly ConversationSummary[] {
    const query = this.query.value.trim().toLowerCase();
    if (query === '') return this.conversations.value;
    return this.conversations.value.filter((item) => item.name.toLowerCase().includes(query) || item.preview.toLowerCase().includes(query));
  }

  get activeState(): MessageViewState {
    const id = this.activeId.value;
    return id === null ? EMPTY : this.state(id);
  }

  get blockedReason(): string | null {
    if (!this.#session.canWrite) return this.#session.writeBlockedReason;
    if (this.activeId.value === null) return '请选择会话。';
    if (this.activeState.status === 'loading') return '消息加载中。';
    return null;
  }

  state(id: string): MessageViewState { return this.messages.value[id] ?? EMPTY; }
  setQuery(value: string): void { this.query.value = value; }
  clearSendError(): void { this.sendError.value = null; }
  dispose(): void { this.#unsubscribe(); }

  private handle(event: GatewayEvent): void {
    if (event.type === 'conversation') this.upsert(event.conversation);
    if (event.type === 'message') {
      const current = this.state(event.message.conversationId);
      const existing = event.message.clientId === undefined ? undefined : current.messages.find((item) => item.clientId === event.message.clientId);
      if (existing !== undefined) this.replace(event.message.conversationId, existing.clientId ?? existing.id, event.message);
      else if (current.status === 'ready') this.append(event.message.conversationId, event.message);
    }
  }
  private append(id: string, message: ChatMessage): void {
    const state = this.state(id);
    this.patch(id, { ...state, status: state.status === 'idle' ? 'ready' : state.status, messages: [...state.messages, message] });
  }
  private replace(id: string, clientId: string, message: ChatMessage): void {
    const state = this.state(id);
    this.patch(id, { ...state, messages: state.messages.map((item) => item.clientId === clientId ? message : item) });
  }
  private patch(id: string, state: MessageViewState): void { this.messages.value = { ...this.messages.value, [id]: state }; }
  private upsert(conversation: ConversationSummary): void {
    const exists = this.conversations.value.some((item) => item.id === conversation.id);
    this.conversations.value = exists
      ? this.conversations.value.map((item) => item.id === conversation.id ? conversation : item)
      : [conversation, ...this.conversations.value];
  }
  private patchConversation(id: string, patch: Partial<ConversationSummary>): void {
    this.conversations.value = this.conversations.value.map((item) => item.id === id ? { ...item, ...patch } : item);
  }
  private now(): string { const date = new Date(); return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`; }
  private message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
}
