import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { StoreFd } from '@kernel';
import type { KernelClient } from '@transport/client';
import { toWire } from '@kernel';
import type { GatewayIo } from './connection';
import { serveConnection } from './connection';
import type { ServerFrame } from './protocol';
import { WebSocketConnection, rejectUpgrade } from './ws';

export type GatewayOptions = {
  readonly client: KernelClient;
  readonly host: string;
  readonly port: number;
};

/**
 * 客户端监听器：HTTP upgrade 成 WebSocket，再交给 serveConnection。
 *
 * 浏览器直接连 ws://host:port/ws；不再需要本地 TCP 桥接层。
 */
export class GatewayServer {
  private readonly server: http.Server;
  private readonly client: KernelClient;
  private readonly connections = new Set<WebSocketConnection>();
  private readonly watchOwners = new Map<StoreFd, WebSocketConnection>();
  private readonly unsubscribeEvents: () => void;
  private readonly unsubscribeInvalidations: () => void;
  private readonly invalidations = new Set<() => void>();

  private constructor(server: http.Server, client: KernelClient) {
    this.server = server;
    this.client = client;
    this.unsubscribeEvents = client.onEvent((watch, event) => {
      const connection = this.watchOwners.get(watch);
      if (connection !== undefined)
        connection.sendJson(toWire({ kind: 'event', watch, event }));
    });
    this.unsubscribeInvalidations = client.onInvalidated(() => {
      this.watchOwners.clear();
      for (const listener of [...this.invalidations]) listener();
    });
  }

  static create(options: GatewayOptions): Promise<GatewayServer | string> {
    return new Promise((resolve) => {
      const server = http.createServer(
        (_request: IncomingMessage, response: ServerResponse) => {
          response.writeHead(404, {
            'Content-Type': 'text/plain; charset=utf-8',
          });
          response.end('not found\n');
        },
      );
      const gateway = new GatewayServer(server, options.client);
      let ready = false;

      server.on('upgrade', (request, socket, head) => {
        gateway.accept(request, socket as Socket, head);
      });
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

  get port(): number {
    const address = this.server.address();
    if (!address || typeof address === 'string') return 0;
    return address.port;
  }

  close(): void {
    this.unsubscribeEvents();
    this.unsubscribeInvalidations();
    this.invalidations.clear();
    this.watchOwners.clear();
    for (const connection of this.connections) connection.close();
    this.connections.clear();
    this.server.close();
    this.server.closeAllConnections();
  }

  private accept(request: IncomingMessage, socket: Socket, head: Buffer): void {
    const url = request.url ?? '';
    const pathname = url.split('?', 1)[0] ?? '';
    if (pathname !== '/ws') {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }
    if (!originAllowed(request)) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }

    const lines = new LineQueue();
    const accepted = WebSocketConnection.accept(request, socket, head, {
      onMessage: (text) => lines.push(text),
      onClose: () => lines.end(),
    });
    if (typeof accepted === 'string') {
      rejectUpgrade(socket, 400, accepted);
      return;
    }
    const connection = accepted;
    this.connections.add(connection);

    const io: GatewayIo = {
      lines,
      send: (frame: ServerFrame) => connection.sendJson(toWire(frame)),
      registerWatch: (fd) => this.watchOwners.set(fd, connection),
      unregisterWatch: (fd) => {
        if (this.watchOwners.get(fd) === connection)
          this.watchOwners.delete(fd);
      },
      onInvalidate: (listener) => {
        this.invalidations.add(listener);
        return () => {
          this.invalidations.delete(listener);
        };
      },
      close: () => connection.close(),
    };

    void serveConnection(io, this.client).finally(() => {
      this.connections.delete(connection);
    });
  }
}

function originAllowed(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  const host = request.headers.host;
  if (host === undefined) return false;
  try {
    const parsed = new URL(origin);
    if (isLoopback(parsed.hostname) && isLoopbackHostHeader(host)) return true;
    return parsed.host === host;
  } catch {
    return false;
  }
}

function isLoopback(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function isLoopbackHostHeader(host: string): boolean {
  try {
    return isLoopback(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** WebSocket 文本帧 → async iterator；连接关闭后结束。 */
class LineQueue implements AsyncIterable<string> {
  private readonly messages: string[] = [];
  private closed = false;
  private wake: (() => void) | undefined;

  push(line: string): void {
    if (this.closed) return;
    this.messages.push(line);
    this.notify();
  }

  end(): void {
    if (this.closed) return;
    this.closed = true;
    this.notify();
  }

  [Symbol.asyncIterator](): AsyncIterator<string> {
    return {
      next: async (): Promise<IteratorResult<string>> => {
        while (this.messages.length === 0 && !this.closed)
          await new Promise<void>((resolve) => {
            this.wake = resolve;
          });
        const value = this.messages.shift();
        if (value !== undefined) return { done: false, value };
        return { done: true, value: undefined };
      },
    };
  }

  private notify(): void {
    const resume = this.wake;
    this.wake = undefined;
    resume?.();
  }
}
