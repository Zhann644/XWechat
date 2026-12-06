import net from 'node:net';
import assert from 'node:assert/strict';
import { fromWire, toWire } from '@kernel';

/**
 * 测试用帧连接：kernel 走 unix socket NDJSON，gateway 走 WebSocket。
 * 自动走 wire 编解码，所以 Uint8Array、Path、StorePath 可以直接读写。
 */
export class FrameSocket {
  private readonly socket: net.Socket | WebSocket;
  private readonly frames: unknown[] = [];
  private wake: (() => void) | undefined;
  private closed = false;

  private constructor(socket: net.Socket | WebSocket) {
    this.socket = socket;

    if (socket instanceof WebSocket) {
      socket.addEventListener('message', (event) => {
        if (typeof event.data !== 'string') return;
        try {
          this.frames.push(fromWire(JSON.parse(event.data)));
        } catch {
          this.closed = true;
        }
        this.resume();
      });
      socket.addEventListener('close', () => this.close());
      socket.addEventListener('error', () => this.close());
      return;
    }

    socket.setEncoding('utf8');
    let buffer = '';
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        const index = buffer.indexOf('\n');
        if (index === -1) break;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.trim() !== '') this.frames.push(fromWire(JSON.parse(line)));
      }
      this.resume();
    });
    socket.on('close', () => this.close());
    socket.on('end', () => this.close());
    socket.on('error', () => this.close());
  }

  static async connectUnix(path: string): Promise<FrameSocket> {
    return new FrameSocket(await connectUnix(path));
  }

  static async connectWebSocket(
    port: number,
    host = '127.0.0.1',
  ): Promise<FrameSocket> {
    return new FrameSocket(await connectWebSocket(host, port));
  }

  send(frame: unknown): void {
    const text = JSON.stringify(toWire(frame));
    if (this.socket instanceof WebSocket) {
      if (this.socket.readyState === WebSocket.OPEN) this.socket.send(text);
      return;
    }
    this.socket.write(`${text}\n`);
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
    if (this.closed) return;
    this.closed = true;
    if (this.socket instanceof WebSocket) this.socket.close();
    else this.socket.destroy();
    this.resume();
  }

  private resume(): void {
    const wake = this.wake;
    this.wake = undefined;
    wake?.();
  }
}

async function connectUnix(path: string): Promise<net.Socket> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const socket = await new Promise<net.Socket | undefined>((resolve) => {
      const candidate = net.createConnection({ path });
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

async function connectWebSocket(
  host: string,
  port: number,
): Promise<WebSocket> {
  const url = `ws://${host}:${port}/ws`;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const socket = await new Promise<WebSocket | undefined>((resolve) => {
      let candidate: WebSocket;
      try {
        candidate = new WebSocket(url);
      } catch {
        resolve(undefined);
        return;
      }
      candidate.addEventListener('open', () => resolve(candidate), {
        once: true,
      });
      candidate.addEventListener(
        'error',
        () => {
          candidate.close();
          resolve(undefined);
        },
        { once: true },
      );
    });
    if (socket !== undefined) return socket;
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
  assert.fail('cannot connect');
}
