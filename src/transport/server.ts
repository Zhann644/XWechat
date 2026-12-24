import net from 'node:net';
import fs from 'node:fs';
import { IOEmitter } from '@utils/io-emitter';
import { StoreNetFrame } from '@kernel/store-utils';
import type { StoreCallResult, StoreFd } from '@kernel/store-utils';
import { Kernel } from '@kernel/kernel';

/**
 * 给另一个进程用的调用通道：把 NDJSON 帧收发伪装成 invoke，形状与 Kernel 的
 * invoke 一致，所以调用方不用区分"本地还是远程"。
 *
 * 每条连接独立一份解析缓冲；socket 文件只在整个监听结束时删，客户端断开不影响
 * 后面的连接。
 */
export class KernelServer {
  private readonly server: net.Server;
  private readonly kernel: Kernel;
  private readonly logger: IOEmitter;
  private readonly sockets = new Set<net.Socket>();

  private constructor(server: net.Server, kernel: Kernel) {
    this.server = server;
    this.kernel = kernel;
    this.logger = kernel.logger;
  }

  static async create(
    socketPath: string,
    kernel: Kernel,
  ): Promise<KernelServer | string> {
    const isListening: Promise<boolean> = new Promise((resolve) => {
      const probe = net.createConnection(socketPath);
      probe.once('connect', () => {
        probe.destroy();
        resolve(true);
      });
      probe.once('error', () => {
        probe.destroy();
        resolve(false);
      });
    });
    if (await isListening)
      return `${socketPath} is already served by another kernel`;

    try {
      fs.rmSync(socketPath, { force: true });
    } catch {
      /* ignore */
    }

    return new Promise((resolve) => {
      const server = net.createServer();
      const kernelServer = new KernelServer(server, kernel);
      server.on('connection', (socket) => kernelServer.accept(socket));
      server.on('close', () => {
        try {
          fs.rmSync(socketPath, { force: true });
        } catch {
          /* ignore */
        }
      });
      server.listen(socketPath, () => {
        kernelServer.logger.emit(
          'log',
          'info',
          `server is listening the socket: ${socketPath}`,
        );
        resolve(kernelServer);
      });
    });
  }

  close(): void {
    this.server.close();
  }

  /** 通知所有连接：当前 store fd 已失效；客户端应清理本地 fd 映射。 */
  invalidate(): void {
    for (const socket of this.sockets) {
      if (socket.destroyed) continue;
      socket.write(
        `${JSON.stringify(StoreNetFrame.toWire({ kind: 'invalidated' }))}\n`,
      );
    }
  }

  /** 一条连接：按行切帧，帧之间可以并发处理，回帧靠 id 对应。 */
  private accept(socket: net.Socket): void {
    socket.setEncoding('utf8');
    let buffer = '';
    const watches = new Set<StoreFd>();
    this.sockets.add(socket);

    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        const index = buffer.indexOf('\n');
        if (index === -1) return;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.trim() !== '') void this.dispatch(socket, line, watches);
      }
    });

    socket.on('close', () => {
      this.sockets.delete(socket);
      for (const fd of watches) void this.kernel.closeWatch(fd);
      watches.clear();
    });

    socket.on('error', (error) =>
      this.logger.emit('log', 'warn', `client error: ${error.message}`),
    );
  }

  private async dispatch(
    socket: net.Socket,
    line: string,
    watches: Set<StoreFd>,
  ): Promise<void> {
    const frame = parseFrame(line);
    if (frame === undefined) return;

    if (frame.kind === 'hello') {
      socket.write(
        `${JSON.stringify(StoreNetFrame.toWire({ kind: 'hello' }))}\n`,
      );
      return;
    }
    if (frame.kind !== 'call') return;

    let result: StoreCallResult;
    if (frame.request.name === 'watch') {
      result = await this.kernel.watch(frame.request, (watch, event) => {
        if (socket.destroyed || !watches.has(watch)) return;
        socket.write(
          `${JSON.stringify(
            StoreNetFrame.toWire({ kind: 'event', watch, event }),
          )}\n`,
        );
      });
      const fd = watchFd(result);
      if (fd !== undefined) watches.add(fd);
    } else if (frame.request.name === 'close') {
      const fd = frame.request.args[0];
      watches.delete(fd);
      result = await this.kernel.closeWatch(fd);
    } else
      // invoke 自己会把 store 的异常收成 StoreCallResult，这里不用再包一层。
      result = await this.kernel.invoke(frame.request);

    // 必须带换行：对面按行扫描，少了这个分隔符会一直等下去。
    socket.write(
      `${JSON.stringify(
        StoreNetFrame.toWire({
          kind: 'return',
          id: frame.id,
          result,
        }),
      )}\n`,
    );
  }
}

function watchFd(result: StoreCallResult): StoreFd | undefined {
  if (!result.ok || !result.value.ok) return undefined;
  const value = result.value.value;
  return typeof value === 'string' ? value : undefined;
}

function parseFrame(line: string): StoreNetFrame | undefined {
  try {
    return StoreNetFrame.fromWire(JSON.parse(line));
  } catch {
    return undefined;
  }
}
