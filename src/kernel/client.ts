import net from 'node:net';
import {
  StoreCallRequest,
  StoreCallResult,
  StoreNetFrame,
} from './store-utils';

/**
 * 另一个进程里对 kernel 的把手：把 NDJSON 帧收发伪装成 invoke。
 * 形状与 Kernel 的 invoke 一致，所以调用方不用区分"本地还是远程"。
 *
 * 参数直接 JSON 化，只有两处就地转换：write 的字节转 base64，read 的结果转回来。
 */
export class KernelClient {
  private readonly socket: net.Socket;
  private readonly pending = new Map<string, (frame: StoreNetFrame) => void>();
  private buffer = '';
  private sequence = 0;

  private constructor(socket: net.Socket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => this.consume(chunk));
    socket.on('close', () => this.failAll('kernel closed the connection'));
    socket.on('error', (error) => this.failAll(error.message));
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
    this.socket.end();
  }

  invoke(request: StoreCallRequest): Promise<StoreCallResult> {
    this.sequence += 1;
    const id = String(this.sequence);

    return new Promise((resolve) => {
      this.pending.set(id, (frame) => {
        this.pending.delete(id);

        if (frame.kind !== 'return') {
          resolve(StoreCallResult.error('call failed'));
          return;
        }

        // 内层是 store 的业务结果，外层是传输是否成功。
        resolve(frame.result);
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
      if (frame.kind !== 'return') return;
      this.pending.get(frame.id)?.(frame);
    } catch {
      return;
    }
  }

  private failAll(message: string): void {
    for (const [, settle] of this.pending) {
      settle({
        kind: 'return',
        id: '',
        result: StoreCallResult.error('call failed'),
        innerError: message,
      });
    }
    this.pending.clear();
  }
}
