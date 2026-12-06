import http from 'node:http';
import net from 'node:net';
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { sendJson, sendText, serveStatic, setSecurityHeaders } from './static';
import { WebSocketConnection, WS_MAX_MESSAGE, rejectUpgrade } from './ws';

/**
 * 本地桥接层。
 *
 * 浏览器 <-> bridge：HTTP 静态资源 + WebSocket。
 * bridge  <-> gateway：每条 WebSocket 对应一条 TCP NDJSON 连接。
 *
 * WebSocket 消息就是 gateway 的 ClientFrame / ServerFrame JSON，桥接层不解析
 * request 语义，只做形状校验和转发；token 只存在于消息里，不写日志。
 */

export type BridgeOptions = {
  readonly host: string;
  readonly port: number;
  readonly gatewayHost: string;
  readonly gatewayPort: number;
  readonly publicDir: string;
  readonly clientDir: string;
  readonly log?: (line: string) => void;
};

export type BridgeServer = {
  readonly host: string;
  readonly port: number;
  close(): Promise<void>;
};

const MAX_FRAME_BYTES = WS_MAX_MESSAGE;
const MAX_GATEWAY_LINE = 8 * 1024 * 1024;

export function createBridgeServer(
  options: BridgeOptions,
): Promise<BridgeServer | string> {
  return new Promise((resolve) => {
    const log =
      options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
    const server = http.createServer((request, response) => {
      setSecurityHeaders(response);
      void (async () => {
        try {
          await routeHttp(request, response, options);
        } catch {
          if (!response.headersSent)
            sendText(response, 500, 'internal error\n');
          else response.destroy();
        }
      })();
    });

    const closers = new Set<() => void>();
    let ready = false;
    let connectionSeq = 0;

    server.on('upgrade', (request, socket, head) => {
      routeUpgrade(
        request,
        socket as Socket,
        head,
        options,
        closers,
        () => (connectionSeq += 1),
        log,
      );
    });

    server.on('clientError', (_error, socket) => {
      socket.destroy();
    });

    server.on('error', (error) => {
      if (!ready) {
        resolve(error.message);
        return;
      }
      log(`[web] http server error: ${error.message}`);
    });

    server.listen(options.port, options.host, () => {
      ready = true;
      const address = server.address();
      const port =
        address && typeof address !== 'string' ? address.port : options.port;
      resolve({
        host: options.host,
        port,
        close: () =>
          new Promise<void>((done) => {
            for (const close of closers) close();
            closers.clear();
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}

async function routeHttp(
  request: IncomingMessage,
  response: http.ServerResponse,
  options: BridgeOptions,
): Promise<void> {
  const method = request.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(response, 405, 'method not allowed\n', { Allow: 'GET, HEAD' });
    return;
  }

  const url = parseUrl(request.url);
  if (url === undefined) {
    sendText(response, 400, 'bad request\n');
    return;
  }
  const pathname = url.pathname;

  if (pathname === '/healthz') {
    const body = JSON.stringify({ ok: true, bridge: 'xwechat-web' });
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
    });
    response.end(method === 'HEAD' ? undefined : body);
    return;
  }

  if (pathname === '/api/info') {
    if (method === 'HEAD') {
      response.writeHead(200);
      response.end();
      return;
    }
    sendJson(response, 200, {
      bridge: 'xwechat-web',
      protocol: 'gateway-websocket-v1',
    });
    return;
  }

  if (pathname === '/favicon.ico') {
    response.writeHead(204);
    response.end();
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    const served = await serveStatic(
      response,
      options.publicDir,
      'index.html',
      method,
    );
    if (!served) sendText(response, 500, 'index.html not found\n');
    return;
  }

  if (pathname === '/style.css') {
    const served = await serveStatic(
      response,
      options.publicDir,
      'style.css',
      method,
    );
    if (!served) sendText(response, 404, 'not found\n');
    return;
  }

  if (pathname.startsWith('/client/')) {
    const served = await serveStatic(
      response,
      options.clientDir,
      pathname.slice('/client/'.length),
      method,
    );
    if (!served) sendText(response, 404, 'not found\n');
    return;
  }

  if (await serveStatic(response, options.publicDir, pathname, method)) return;
  sendText(response, 404, 'not found\n');
}

function routeUpgrade(
  request: IncomingMessage,
  socket: Socket,
  head: Buffer,
  options: BridgeOptions,
  closers: Set<() => void>,
  nextConnectionId: () => number,
  log: (line: string) => void,
): void {
  const url = parseUrl(request.url);
  if (url === undefined || url.pathname !== '/ws') {
    rejectUpgrade(socket, 404, 'Not Found');
    return;
  }
  if (!originAllowed(request)) {
    log('[web] rejected websocket from a different origin');
    rejectUpgrade(socket, 403, 'Forbidden');
    return;
  }

  const id = nextConnectionId();
  const gateway = net.createConnection({
    host: options.gatewayHost,
    port: options.gatewayPort,
  });
  let gatewayBuffer = '';
  let finished = false;
  const holder: { current: WebSocketConnection | undefined } = {
    current: undefined,
  };

  const stopGateway = (): void => {
    try {
      gateway.destroy();
    } catch {
      /* ignore */
    }
  };
  const stopSocket = (): void => {
    holder.current?.close(1001, 'bridge shutting down');
  };
  const finish = (): void => {
    if (finished) return;
    finished = true;
    closers.delete(stopGateway);
    closers.delete(stopSocket);
    gateway.end();
    setTimeout(() => gateway.destroy(), 1000).unref();
  };

  const accepted = WebSocketConnection.accept(request, socket, head, {
    onMessage: (text) => {
      if (holder.current === undefined) return;
      const frame = validateClientFrame(text);
      if (!frame.ok) {
        log(`[web] ws#${id} rejected frame: ${frame.error}`);
        holder.current.close(1008, 'invalid frame');
        return;
      }
      if (gateway.destroyed) {
        holder.current.close(1011, 'gateway unavailable');
        return;
      }
      try {
        gateway.write(`${JSON.stringify(frame.frame)}\n`);
      } catch {
        holder.current.close(1011, 'gateway write failed');
      }
    },
    onClose: () => {
      finish();
      log(`[web] ws#${id} closed`);
    },
  });

  if (typeof accepted === 'string') {
    rejectUpgrade(socket, 400, 'Bad Request');
    stopGateway();
    return;
  }
  holder.current = accepted;

  closers.add(stopGateway);
  closers.add(stopSocket);

  gateway.setEncoding('utf8');
  gateway.on('connect', () => {
    log(`[web] ws#${id} connected to gateway`);
  });
  gateway.on('data', (chunk: string) => {
    gatewayBuffer += chunk;
    for (;;) {
      const index = gatewayBuffer.indexOf('\n');
      if (index === -1) break;
      const line = gatewayBuffer.slice(0, index);
      gatewayBuffer = gatewayBuffer.slice(index + 1);
      if (line.trim() !== '') holder.current?.sendText(line);
    }
    if (gatewayBuffer.length > MAX_GATEWAY_LINE) {
      log(`[web] ws#${id} gateway response too large`);
      holder.current?.close(1011, 'gateway response too large');
      stopGateway();
    }
  });
  gateway.on('error', (error) => {
    log(`[web] ws#${id} gateway error: ${error.message}`);
    holder.current?.close(1011, 'gateway unavailable');
    finish();
  });
  gateway.on('close', () => {
    log(`[web] ws#${id} gateway connection closed`);
    holder.current?.close(1011, 'gateway closed');
    finish();
  });
}

type ValidatedFrame =
  | { readonly ok: true; readonly frame: Record<string, unknown> }
  | { readonly ok: false; readonly error: string };

/**
 * 只允许 gateway 的 call 帧形状。request 的语义交给 gateway / store；
 * credential 只检查有两个字符串字段，绝不记录值。
 */
function validateClientFrame(text: string): ValidatedFrame {
  if (Buffer.byteLength(text) > MAX_FRAME_BYTES)
    return { ok: false, error: 'frame too large' };

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid json' };
  }
  if (!isRecord(value)) return { ok: false, error: 'frame is not an object' };
  if (value['kind'] !== 'call')
    return { ok: false, error: 'kind must be call' };

  const id = value['id'];
  if (typeof id !== 'string' || id.length === 0 || id.length > 128)
    return { ok: false, error: 'invalid id' };

  const request = value['request'];
  if (!isRecord(request)) return { ok: false, error: 'invalid request' };

  const frame: Record<string, unknown> = { kind: 'call', id, request };
  const credential = value['credential'];
  if (credential !== undefined) {
    if (!isRecord(credential))
      return { ok: false, error: 'invalid credential' };
    const uid = credential['uid'];
    const token = credential['token'];
    if (typeof uid !== 'string' || typeof token !== 'string')
      return { ok: false, error: 'invalid credential' };
    frame['credential'] = { uid, token };
  }
  return { ok: true, frame };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  // eslint-disable-next-line no-restricted-syntax
  return typeof value === 'object' && value !== null;
}

function parseUrl(raw: string | undefined): URL | undefined {
  if (raw === undefined) return undefined;
  try {
    return new URL(raw, 'http://localhost');
  } catch {
    return undefined;
  }
}

/**
 * 防跨站 WebSocket：浏览器一定带 Origin；只允许和 Host 同一回环端口的 Origin。
 * 非浏览器客户端（测试、CLI）没有 Origin，按本地工具放行。
 */
function originAllowed(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  if (typeof origin !== 'string' || origin === '') return false;

  const hostHeader = request.headers.host;
  if (typeof hostHeader !== 'string' || hostHeader === '') return false;

  let originUrl: URL;
  let hostUrl: URL;
  try {
    originUrl = new URL(origin);
    hostUrl = new URL(`http://${hostHeader}`);
  } catch {
    return false;
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:')
    return false;

  return (
    originUrl.port === hostUrl.port &&
    isLoopbackHost(originUrl.hostname) &&
    isLoopbackHost(hostUrl.hostname)
  );
}

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}
