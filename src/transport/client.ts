import net from 'node:net';
import {
  StoreCallRequest,
  StoreCallResult,
  StoreFd,
  StoreNetFrame,
  WatchEvent,
} from '@kernel/store-utils';

export type KernelEventListener = (watch: StoreFd, event: WatchEvent) => void;
export type KernelInvalidationListener = () => void;

/**
 * 另一个进程里对 kernel 的把手：把 NDJSON 帧收发伪装成 invoke。
 * 形状与 Kernel 的 invoke 一致，所以调用方不用区分"本地还是远程"。
 *
 * 参数直接 JSON 化，只有两处就地转换：write 的字节转 base64，read 的结果转回来。
 */
export class KernelClient {
  private readonly socket: net.Socket;
  private readonly pending = new Map<
    string,
    (result: StoreCallResult) => void
  >();
  private buffer = '';
  private sequence = 0;
  private readonly listeners = new Set<KernelEventListener>();
  private readonly invalidationListeners =
    new Set<KernelInvalidationListener>();

  private constructor(socket: net.Socket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => this.consume(chunk));
    socket.on('close', () => this.failAll());
    socket.on('error', () => this.failAll());
  }

  static connect(socketPath: string): Promise<KernelClient | string> {
    return new Promise((resolve) => {
      const socket = net.createConnection(socketPath);
      const onError = (error: Error) => resolve(error.message);
      socket.once('error', onError);
      socket.once('connect', () => {
        socket.off('error', onError);
        resolve(new KernelClient(socket));
      });
    });
  }

  close(): void {
    this.listeners.clear();
    this.invalidationListeners.clear();
    this.socket.end();
  }

  onEvent(listener: KernelEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onInvalidated(listener: KernelInvalidationListener): () => void {
    this.invalidationListeners.add(listener);
    return () => {
      this.invalidationListeners.delete(listener);
    };
  }

  invoke(request: StoreCallRequest): Promise<StoreCallResult> {
    this.sequence += 1;
    const id = String(this.sequence);

    return new Promise((resolve) => {
      this.pending.set(id, (result) => {
        this.pending.delete(id);
        resolve(result);
      });

      this.socket.write(
        `${JSON.stringify(
          StoreNetFrame.toWire({
            kind: 'call',
            id,
            request: request,
          }),
        )}\n`,
      );
    });
  }

  private consume(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const index = this.buffer.indexOf('\n');
      if (index === -1) return;
      const line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      if (line.trim() !== '') this.dispatch(line);
    }
  }

  private dispatch(line: string): void {
    try {
      const frame = StoreNetFrame.fromWire(JSON.parse(line));
      if (frame.kind === 'event') {
        for (const listener of this.listeners)
          listener(frame.watch, frame.event);
        return;
      }
      if (frame.kind === 'invalidated') {
        for (const listener of this.invalidationListeners) listener();
        return;
      }
      if (frame.kind !== 'return') return;
      this.pending.get(frame.id)?.(frame.result);
    } catch {
      return;
    }
  }

  private failAll(): void {
    for (const [, settle] of this.pending)
      settle(StoreCallResult.error('call failed'));

    this.pending.clear();
  }
}
