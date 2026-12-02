import net from 'node:net';
import fs from 'node:fs';
import { IOEmitter } from '@utils/io-emitter';
import { StoreCallResult, StoreNetFrame } from './store-utils';
import { Kernel } from './kernel';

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
    if (await isListening) {
      return `${socketPath} is already served by another kernel`;
    }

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

  /** 一条连接：按行切帧，帧之间可以并发处理，回帧靠 id 对应。 */
  private accept(socket: net.Socket): void {
    socket.setEncoding('utf8');
    let buffer = '';

    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        const index = buffer.indexOf('\n');
        if (index === -1) return;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.trim() !== '') void this.dispatch(socket, line);
      }
    });

    socket.on('error', (error) =>
      this.logger.emit('log', 'warn', `client error: ${error.message}`),
    );
  }

  private async dispatch(socket: net.Socket, line: string): Promise<void> {
    try {
      const frame = StoreNetFrame.fromWire(JSON.parse(line));

      if (frame.kind === 'hello') {
        socket.write(
          `${JSON.stringify(StoreNetFrame.toWire({ kind: 'hello' }))}\n`,
        );
        return;
      }
      if (frame.kind !== 'call') return;

      // store 抛异常也要回一帧：不回的话对面会一直等下去。
      let result: StoreCallResult;
      try {
        result = await this.kernel.invoke(frame.request);
      } catch {
        result = StoreCallResult.error('call failed');
      }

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
    } catch {
      return;
    }
  }
}
