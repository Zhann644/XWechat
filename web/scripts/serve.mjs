import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number.parseInt(process.env.PORT ?? '5173', 10);
const host = process.env.XWECHAT_WEB_HOST ?? '127.0.0.1';
const gatewayHost = process.env.XWECHAT_GATEWAY_HOST ?? '127.0.0.1';
const gatewayPort = Number.parseInt(
  process.env.XWECHAT_GATEWAY_PORT ?? '3081',
  10,
);

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const relativePath =
      pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = resolve(root, relativePath);

    if (filePath !== root && !filePath.startsWith(root + sep)) {
      response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Forbidden');
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, {
      'content-type':
        contentTypes[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(body);
  } catch (error) {
    const forbidden =
      error instanceof Error && 'code' in error && error.code === 'EACCES';
    response.writeHead(forbidden ? 403 : 404, {
      'content-type': 'text/plain; charset=utf-8',
    });
    response.end(forbidden ? 'Forbidden' : 'Not found');
  }
});

server.on('error', (error) => {
  console.error(`无法启动服务器：${error.message}`);
  process.exitCode = 1;
});

server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (pathname !== '/ws') {
    socket.destroy();
    return;
  }

  const upstream = connect({
    host: gatewayHost,
    port: gatewayPort,
  });

  upstream.on('connect', () => {
    const lines = [
      `${request.method} ${request.url} HTTP/${request.httpVersion}`,
    ];
    for (let index = 0; index < request.rawHeaders.length; index += 2) {
      lines.push(
        `${request.rawHeaders[index]}: ${request.rawHeaders[index + 1]}`,
      );
    }
    lines.push('', '');
    upstream.write(lines.join('\r\n'));
    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  upstream.on('error', () => socket.destroy());
  upstream.on('close', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  socket.on('close', () => upstream.destroy());
});

server.listen(port, host, () => {
  const displayHost = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`XWechat web 运行于 http://${displayHost}:${port}`);
  console.log(
    `WebSocket 转发 ${displayHost}:${port}/ws -> ${gatewayHost}:${gatewayPort}/ws`,
  );
});
