import net from 'node:net';
import type { KernelClient } from '@kernel';
import { serveConnection } from './connection';

export type GatewayOptions = {
  readonly client: KernelClient;
  readonly host: string;
  readonly port: number;
};

/**
 * 客户端监听器：accept 之后把 socket 交给 serveConnection，
 * 每条连接一个独立的 async 任务，互不共享身份。
 */
export class GatewayServer {
  private readonly server: net.Server;
  private readonly client: KernelClient;
  private readonly sockets = new Set<net.Socket>();

  private constructor(server: net.Server, client: KernelClient) {
    this.server = server;
    this.client = client;
  }

  static create(options: GatewayOptions): Promise<GatewayServer | string> {
    return new Promise((resolve) => {
      const server = net.createServer();
      const gateway = new GatewayServer(server, options.client);
      let ready = false;

      server.on('connection', (socket) => gateway.accept(socket));
      server.on('error', (error) => {
        if (!ready) {
          resolve(error.message);
          return;
        }
        console.error(`gateway server error: ${error.message}`);
      });
      server.listen(options.port, options.host, () => {
        ready = true;
        resolve(gateway);
      });
    });
  }

  /** 实际监听端口：传 0 时由系统分配。 */
  get port(): number {
    const address = this.server.address();
    if (!address || typeof address === 'string') return 0;
    return address.port;
  }

  close(): void {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    this.server.close();
  }

  private accept(socket: net.Socket): void {
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    void this.handle(socket);
  }

  private async handle(socket: net.Socket): Promise<void> {
    try {
      await serveConnection(socket, this.client);
    } catch {
      // 单条连接出错不影响其他连接。
      socket.destroy();
    }
  }
}
