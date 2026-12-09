import net from 'node:net';

export type ControlResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

type ControlReturn = {
  readonly kind: 'control-return';
  readonly id: string;
  readonly result: ControlResult;
};

/** 连 kernel control socket 的极简客户端；只发 run。 */
export class ControlClient {
  private readonly socket: net.Socket;
  private readonly pending = new Map<string, (result: ControlResult) => void>();
  private buffer = '';
  private sequence = 0;

  private constructor(socket: net.Socket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => this.consume(chunk));
    socket.on('close', () => this.failAll());
    socket.on('error', () => this.failAll());
  }

  static connect(path: string): Promise<ControlClient | string> {
    return new Promise((resolve) => {
      const socket = net.createConnection({ path });
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(`control connect timeout: ${path}`);
      }, 3000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(new ControlClient(socket));
      });
      socket.once('error', (error) => {
        clearTimeout(timer);
        resolve(error.message);
      });
    });
  }

  close(): void {
    this.socket.end();
  }

  run(file: string): Promise<ControlResult> {
    this.sequence += 1;
    const id = String(this.sequence);
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.socket.write(
        `${JSON.stringify({
          kind: 'control',
          id,
          op: 'run',
          file,
        })}\n`,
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
      const frame = JSON.parse(line) as ControlReturn;
      if (frame.kind !== 'control-return') return;
      this.pending.get(frame.id)?.(frame.result);
      this.pending.delete(frame.id);
    } catch {
      return;
    }
  }

  private failAll(): void {
    for (const [id, settle] of [...this.pending]) {
      this.pending.delete(id);
      settle({ ok: false, error: 'control disconnected' });
    }
  }
}
