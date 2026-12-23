import type {
  ClientFrame,
  Credential,
  WatchEvent,
  WatchEventKind,
} from '@shared/protocol';

export type GatewayCredential = Credential;

export interface GatewayReply {
  readonly ok: boolean;
  readonly value?: unknown;
  readonly error?: string;
}

export type GatewayEvent = WatchEvent & { readonly watch: string };

export interface GatewayEndpoint {
  call(
    name: string,
    args: readonly unknown[],
    credential?: GatewayCredential,
  ): Promise<GatewayReply>;
  subscribeEvents(listener: (event: GatewayEvent) => void): () => void;
}

interface PendingCall {
  readonly resolve: (reply: GatewayReply) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

const CALL_TIMEOUT = 10000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && Boolean(value);
}

function isWatchEventKind(value: unknown): value is WatchEventKind {
  return (
    value === 'created' ||
    value === 'updated' ||
    value === 'deleted' ||
    value === 'renamed'
  );
}

function defaultGatewayUrl(): string {
  if (window.location.host === '') return 'ws://127.0.0.1:3081/ws';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export class GatewayClient implements GatewayEndpoint {
  readonly #url: string;
  readonly #pending = new Map<string, PendingCall>();
  readonly #listeners: Array<(event: GatewayEvent) => void> = [];
  #socket: WebSocket | undefined;
  #connecting: Promise<GatewayReply> | undefined;
  #sequence = 0;

  constructor(url: string = defaultGatewayUrl()) {
    this.#url = url;
  }

  async call(
    name: string,
    args: readonly unknown[],
    credential?: GatewayCredential,
  ): Promise<GatewayReply> {
    const ready = await this.connect();
    if (!ready.ok) return ready;

    const socket = this.#socket;
    if (socket === undefined || socket.readyState !== WebSocket.OPEN)
      return { ok: false, error: 'connection is not open' };

    this.#sequence += 1;
    const id = String(this.#sequence);
    return new Promise<GatewayReply>((resolve) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        resolve({ ok: false, error: 'request timeout' });
      }, CALL_TIMEOUT);
      this.#pending.set(id, { resolve, timer });

      const frame: ClientFrame = {
        kind: 'call',
        id,
        request: { name, args },
        ...(credential === undefined ? {} : { credential }),
      };

      try {
        socket.send(JSON.stringify(frame));
      } catch {
        clearTimeout(timer);
        this.#pending.delete(id);
        resolve({ ok: false, error: 'send failed' });
      }
    });
  }

  subscribeEvents(listener: (event: GatewayEvent) => void): () => void {
    this.#listeners.push(listener);
    return () => {
      const index = this.#listeners.indexOf(listener);
      if (index !== -1) this.#listeners.splice(index, 1);
    };
  }

  private connect(): Promise<GatewayReply> {
    const current = this.#socket;
    if (
      current !== undefined &&
      current.readyState === WebSocket.OPEN
    )
      return Promise.resolve({ ok: true });
    if (this.#connecting !== undefined) return this.#connecting;

    const connecting = new Promise<GatewayReply>((resolve) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(this.#url);
      } catch {
        resolve({ ok: false, error: 'WebSocket creation failed' });
        return;
      }

      this.#socket = socket;

      socket.addEventListener('open', () => {
        this.#connecting = undefined;
        resolve({ ok: true });
      });
      socket.addEventListener('message', (event) => {
        this.handleMessage(event);
      });
      socket.addEventListener('error', () => {
        this.#connecting = undefined;
        resolve({ ok: false, error: 'WebSocket connection failed' });
      });
      socket.addEventListener('close', () => {
        this.#connecting = undefined;
        if (this.#socket === socket) this.#socket = undefined;
        this.failPending('connection closed');
      });
    });
    this.#connecting = connecting;
    return connecting;
  }

  private handleMessage(event: MessageEvent): void {
    if (typeof event.data !== 'string') return;

    let frame: unknown;
    try {
      frame = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!isRecord(frame)) return;

    if (frame['kind'] === 'event') {
      this.handleEvent(frame);
      return;
    }
    if (frame['kind'] !== 'return') return;

    const id = frame['id'];
    if (typeof id !== 'string') return;
    const pending = this.#pending.get(id);
    if (pending === undefined) return;

    this.#pending.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(this.parseReply(frame['result']));
  }

  private handleEvent(frame: Record<string, unknown>): void {
    const watch = frame['watch'];
    const event = frame['event'];
    if (typeof watch !== 'string' || !isRecord(event)) return;

    const kind = event['kind'];
    const path = event['path'];
    const at = event['at'];
    const seq = event['seq'];
    if (
      !isWatchEventKind(kind) ||
      typeof path !== 'string' ||
      typeof at !== 'number' ||
      typeof seq !== 'number'
    )
      return;

    const next: GatewayEvent = { watch, kind, path, at, seq };
    for (const listener of [...this.#listeners]) listener(next);
  }

  private parseReply(result: unknown): GatewayReply {
    if (!isRecord(result)) return { ok: false, error: 'invalid response' };
    if (result['ok'] !== true)
      return {
        ok: false,
        error:
          typeof result['error'] === 'string'
            ? result['error']
            : 'call failed',
      };

    const inner = result['value'];
    if (!isRecord(inner)) return { ok: false, error: 'invalid response' };
    if (inner['ok'] !== true)
      return {
        ok: false,
        error:
          typeof inner['error'] === 'string'
            ? inner['error']
            : 'store call failed',
      };
    return { ok: true, value: inner['value'] };
  }

  private failPending(error: string): void {
    const pending = [...this.#pending.values()];
    this.#pending.clear();
    for (const call of pending) {
      clearTimeout(call.timer);
      call.resolve({ ok: false, error });
    }
  }
}
