import { Signal } from '../signal.js';
import {
  createGroupConversation,
  createInitialConversations,
  createOutgoingMessage,
  type ChatMessage,
  type Conversation,
} from './mock.js';

/** 与 gateway 的连接阶段；第一版固定为 local。 */
export type ConnectionPhase = 'local' | 'connecting' | 'connected' | 'offline';

/** 顶部状态点旁的文案。 */
export const CONNECTION_LABELS: Record<ConnectionPhase, string> = {
  local: '本地预览',
  connecting: '连接中',
  connected: '已连接',
  offline: '已断开',
};

/** 状态点的 tooltip。 */
export const CONNECTION_TITLES: Record<ConnectionPhase, string> = {
  local: '当前使用本地 Mock 数据，尚未连接 Gateway',
  connecting: '正在连接 Gateway',
  connected: 'Gateway 已连接',
  offline: 'Gateway 连接已断开',
};

/**
 * 界面状态与数据的最小 store。
 *
 * 所有可变数据都放在 Signal 里，视图只读取 Signal / 调用动作方法。
 * 后续接真实数据时，可以把构造参数换成 Gateway 快照，并在收到推送时
 * 写入 conversations；界面层不需要知道数据来自 mock 还是 gateway。
 */
export class ChatStore {
  readonly conversations: Signal<readonly Conversation[]>;
  readonly activeId: Signal<string>;
  readonly query: Signal<string>;
  readonly connection: Signal<ConnectionPhase>;

  #messageSequence = 0;
  #groupSequence = 0;

  constructor(seed: readonly Conversation[] = createInitialConversations()) {
    const initial = [...seed];
    this.conversations = new Signal<readonly Conversation[]>(initial);
    this.activeId = new Signal(initial[0]?.id ?? '');
    this.query = new Signal('');
    this.connection = new Signal<ConnectionPhase>('local');
  }

  /** 当前会话；没有选中或已被移除时返回 null。 */
  get activeConversation(): Conversation | null {
    const id = this.activeId.value;
    return this.conversations.value.find((item) => item.id === id) ?? null;
  }

  /** 按搜索词过滤后的会话列表。 */
  get visibleConversations(): readonly Conversation[] {
    const query = this.query.value.trim().toLowerCase();
    const items = this.conversations.value;
    if (query === '') {
      return items;
    }
    return items.filter((item) => {
      if (item.name.toLowerCase().includes(query)) {
        return true;
      }
      return item.messages.some((message) =>
        message.text.toLowerCase().includes(query),
      );
    });
  }

  select(id: string): void {
    const selected = this.conversations.value.find((item) => item.id === id);
    if (selected === undefined) {
      return;
    }
    if (selected.unread > 0) {
      this.conversations.value = this.conversations.value.map((item) =>
        item.id === id ? { ...item, unread: 0 } : item,
      );
    }
    this.activeId.value = id;
  }

  setQuery(query: string): void {
    this.query.value = query;
  }

  /** 第一版由本地按钮触发；接入 gateway 后改为写入服务端返回的会话。 */
  createGroup(): Conversation {
    this.#groupSequence += 1;
    const group = createGroupConversation(this.#groupSequence);
    this.conversations.value = [group, ...this.conversations.value];
    this.query.value = '';
    this.activeId.value = group.id;
    return group;
  }

  /** 追加一条本地消息；空文本会被忽略并返回 null。 */
  sendMessage(text: string): ChatMessage | null {
    const content = text.trim();
    if (content === '') {
      return null;
    }

    const id = this.activeId.value;
    const current = this.conversations.value.find((item) => item.id === id);
    if (current === undefined) {
      return null;
    }

    this.#messageSequence += 1;
    const outgoing = createOutgoingMessage(content, this.#messageSequence);
    const updated: Conversation = {
      ...current,
      messages: [...current.messages, outgoing],
      time: outgoing.time,
      unread: 0,
    };

    this.conversations.value = this.conversations.value.map((item) =>
      item.id === id ? updated : item,
    );
    return outgoing;
  }

  /** 预留给后续 gateway 状态推送。 */
  setConnection(phase: ConnectionPhase): void {
    this.connection.value = phase;
  }
}
