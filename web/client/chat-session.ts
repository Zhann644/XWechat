import type { MessageInfo, WatchHandle, XwechatClient } from './gateway.js';
import type { WatchEvent } from './protocol.js';

/** 只依赖 gateway 客户端的三个方法，方便测试注入假实现。 */
export type ChatSessionClient = Pick<
  XwechatClient,
  'listMessages' | 'readMessage' | 'watch'
>;

export type MessageChange = 'replace' | 'append' | 'update';

export type ChatSessionOptions = {
  readonly pageSize?: number;
  readonly onMessages: (
    messages: readonly MessageInfo[],
    change: MessageChange,
  ) => void;
  readonly onNewMessage?: (message: MessageInfo) => void;
  readonly onStatus?: (
    message: string,
    kind: 'info' | 'error' | 'success',
  ) => void;
};

/**
 * 单个群的消息会话：
 * - 先订阅 /group/<gid>/messages，再拉一次快照；
 * - 收到 created/updated 时读取该 mid 并追加/替换；
 * - 删除/重命名或读取失败时回退到快照刷新；
 * - close 后取消监听并 close watch fd，旧事件不会再回调。
 */
export class ChatSession {
  private readonly client: ChatSessionClient;
  private readonly gid: string;
  private readonly options: ChatSessionOptions;
  private readonly pageSize: number;

  private messages: MessageInfo[] = [];
  private watch: WatchHandle | undefined;
  private closed = false;
  private opened = false;
  private loading = false;
  private reloadAgain = false;
  private watchOpening = false;
  private generation = 0;

  constructor(
    client: ChatSessionClient,
    gid: string,
    options: ChatSessionOptions,
  ) {
    this.client = client;
    this.gid = gid;
    this.options = options;
    this.pageSize = options.pageSize ?? 50;
  }

  get currentMessages(): readonly MessageInfo[] {
    return this.messages;
  }

  async open(): Promise<void> {
    if (this.closed || this.opened) return;
    this.opened = true;
    await this.ensureWatch();
    await this.reload();
  }

  /** 手动兜底：watch 可能失败过，这里会重试订阅并拉一次快照。 */
  async refresh(): Promise<void> {
    if (this.closed) return;
    await this.ensureWatch();
    await this.reload();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.generation += 1;
    const watch = this.watch;
    this.watch = undefined;
    if (watch !== undefined) await watch.close();
  }

  private async ensureWatch(): Promise<void> {
    if (this.closed || this.watch !== undefined || this.watchOpening) return;

    this.watchOpening = true;
    try {
      const watched = await this.client.watch(
        `/group/${this.gid}/messages`,
        (event) => this.handleEvent(event),
        { recursive: false },
      );
      if (this.closed) {
        if (watched.ok) await watched.value.close();
        return;
      }
      if (!watched.ok) {
        this.options.onStatus?.(
          `实时消息不可用（${watched.error}），可手动刷新`,
          'error',
        );
        return;
      }
      this.watch = watched.value;
    } finally {
      this.watchOpening = false;
    }
  }

  private handleEvent(event: WatchEvent): void {
    if (this.closed) return;

    if (event.kind !== 'created' && event.kind !== 'updated') {
      void this.reload();
      return;
    }
    if (this.loading) {
      this.reloadAgain = true;
      return;
    }

    const mid = event.path.split('/').pop();
    if (mid === undefined || mid === '') {
      void this.reload();
      return;
    }
    void this.applyEvent(mid, event.kind);
  }

  private async applyEvent(
    mid: string,
    kind: 'created' | 'updated',
  ): Promise<void> {
    const result = await this.client.readMessage(this.gid, mid);
    if (this.closed) return;
    if (!result.ok) {
      this.options.onStatus?.(
        `读取新消息失败（${result.error}），已刷新当前页`,
        'error',
      );
      void this.reload();
      return;
    }

    const index = this.messages.findIndex((message) => message.mid === mid);
    if (index >= 0) {
      this.messages[index] = result.value;
      this.options.onMessages([...this.messages], 'update');
      return;
    }
    if (kind === 'updated') {
      void this.reload();
      return;
    }

    this.messages = [...this.messages, result.value];
    this.options.onMessages([...this.messages], 'append');
    if (kind === 'created') this.options.onNewMessage?.(result.value);
  }

  /** 拉一次最近消息快照；只保留最后 pageSize 条。 */
  private async reload(): Promise<void> {
    if (this.closed) return;
    if (this.loading) {
      this.reloadAgain = true;
      return;
    }

    this.loading = true;
    const generation = this.generation;
    this.options.onStatus?.('正在加载消息…', 'info');

    const mids = await this.client.listMessages(
      this.gid,
      0,
      Number.MAX_SAFE_INTEGER,
    );
    if (this.closed || generation !== this.generation) return;
    if (!mids.ok) {
      this.loading = false;
      this.options.onStatus?.(`加载消息失败: ${mids.error}`, 'error');
      return;
    }

    const recent = mids.value.slice(-this.pageSize);
    const messages: MessageInfo[] = [];
    for (const mid of recent) {
      const message = await this.client.readMessage(this.gid, mid);
      if (this.closed || generation !== this.generation) return;
      if (!message.ok) continue;
      messages.push(message.value);
    }

    this.messages = messages;
    this.loading = false;
    this.options.onMessages(messages, 'replace');
    if (this.watch !== undefined) this.options.onStatus?.('', 'info');

    if (this.reloadAgain) {
      this.reloadAgain = false;
      void this.reload();
    }
  }
}
