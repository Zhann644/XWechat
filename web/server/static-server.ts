import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { sendJson, sendText, serveStatic, setSecurityHeaders } from './static';

/**
 * 只服务静态资源的本地 HTTP 服务器。
 *
 * 它不再代理 gateway，也不处理 WebSocket upgrade：
 * 浏览器拿到静态页面后，按 /api/config 里的 gatewayUrl 直接连 gateway 的 /ws。
 */

export type StaticServerOptions = {
  readonly host: string;
  readonly port: number;
  readonly publicDir: string;
  readonly clientDir: string;
  /** 浏览器要连接的 gateway WebSocket，例如 ws://127.0.0.1:3081/ws。 */
  readonly gatewayUrl: string;
  readonly log?: (line: string) => void;
};

export type StaticServer = {
  readonly host: string;
  readonly port: number;
  readonly gatewayUrl: string;
  close(): Promise<void>;
};

export function createStaticServer(
  options: StaticServerOptions,
): Promise<StaticServer | string> {
  return new Promise((resolve) => {
    const log =
      options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
    const connectSources = gatewayConnectSources(options.gatewayUrl);

    const server = http.createServer((request, response) => {
      setSecurityHeaders(response, connectSources);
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

    let ready = false;
    server.on('clientError', (_error, socket) => {
      socket.destroy();
    });
    server.on('error', (error) => {
      if (!ready) {
        resolve(error.message);
        return;
      }
      log(`[web] static server error: ${error.message}`);
    });

    server.listen(options.port, options.host, () => {
      ready = true;
      const address = server.address();
      const port =
        address && typeof address !== 'string' ? address.port : options.port;
      resolve({
        host: options.host,
        port,
        gatewayUrl: options.gatewayUrl,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}

async function routeHttp(
  request: IncomingMessage,
  response: ServerResponse,
  options: StaticServerOptions,
): Promise<void> {
  const method = request.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(response, 405, 'method not allowed\n', { Allow: 'GET, HEAD' });
    return;
  }

  const pathname = parsePathname(request.url);
  if (pathname === undefined) {
    sendText(response, 400, 'bad request\n');
    return;
  }

  if (pathname === '/healthz') {
    const body = JSON.stringify({ ok: true, static: 'xwechat-web' });
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
    });
    response.end(method === 'HEAD' ? undefined : body);
    return;
  }

  if (pathname === '/api/config') {
    if (method === 'HEAD') {
      response.writeHead(200);
      response.end();
      return;
    }
    sendJson(response, 200, { gatewayUrl: options.gatewayUrl });
    return;
  }

  // 本服务只提供静态资源，不处理 gateway 的 WebSocket 入口。
  if (pathname === '/ws') {
    sendText(response, 404, 'not found\n');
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

/** CSP 只放行静态页自身和配置里的 gateway origin。 */
function gatewayConnectSources(gatewayUrl: string): string[] {
  try {
    const url = new URL(gatewayUrl);
    if (url.protocol === 'ws:' || url.protocol === 'wss:')
      return [`${url.protocol}//${url.host}`];
  } catch {
    /* fall through */
  }
  return ['ws://127.0.0.1:3081'];
}

function parsePathname(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  try {
    return new URL(raw, 'http://localhost').pathname;
  } catch {
    return undefined;
  }
}
