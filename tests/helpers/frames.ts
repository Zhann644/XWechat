import net from 'node:net';
import assert from 'node:assert/strict';
import { fromWire, toWire } from '@kernel';

/**
 * 测试用的帧 socket：发/收 NDJSON，自动走 kernel 的 wire 编解码，
 * 所以 Uint8Array、Path、StorePath 可以直接读写。
 */
export class FrameSocket {
  private readonly socket: net.Socket;
  private buffer = '';
  private readonly frames: unknown[] = [];
  private wake: (() => void) | undefined;
  private closed = false;

  private constructor(socket: net.Socket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      this.buffer += chunk;
      for (;;) {
        const index = this.buffer.indexOf('\n');
        if (index === -1) break;
        const line = this.buffer.slice(0, index);
        this.buffer = this.buffer.slice(index + 1);
        if (line.trim() !== '') this.frames.push(fromWire(JSON.parse(line)));
      }
      this.resume();
    });
    socket.on('close', () => this.close());
    socket.on('end', () => this.close());
    socket.on('error', () => this.close());
  }

  static async connectUnix(path: string): Promise<FrameSocket> {
    return new FrameSocket(await connect({ path }));
  }

  static async connectTcp(
    port: number,
    host = '127.0.0.1',
  ): Promise<FrameSocket> {
    return new FrameSocket(await connect({ port, host }));
  }

  send(frame: unknown): void {
    this.socket.write(`${JSON.stringify(toWire(frame))}\n`);
  }

  /** 下一帧；连接关闭且没有缓存帧时返回 undefined。 */
  async read(): Promise<unknown> {
    while (this.frames.length === 0) {
      if (this.closed) return undefined;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
    return this.frames.shift();
  }

  close(): void {
    this.closed = true;
    this.socket.destroy();
    this.resume();
  }

  private resume(): void {
    const wake = this.wake;
    this.wake = undefined;
    wake?.();
  }
}

async function connect(options: net.NetConnectOpts): Promise<net.Socket> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const socket = await new Promise<net.Socket | undefined>((resolve) => {
      const candidate = net.createConnection(options);
      candidate.once('connect', () => resolve(candidate));
      candidate.once('error', () => {
        candidate.destroy();
        resolve(undefined);
      });
    });
    if (socket !== undefined) return socket;
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
  assert.fail('cannot connect');
}
