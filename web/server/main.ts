import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createBridgeServer } from './bridge';

/**
 * Web 桥接层入口。
 *
 * 用法: node dist/web.js
 *
 * 环境变量:
 *   XWECHAT_WEB_HOST           默认 127.0.0.1（只监听本机）
 *   XWECHAT_WEB_PORT           默认 3082
 *   XWECHAT_GATEWAY_HOST       默认 127.0.0.1
 *   XWECHAT_GATEWAY_PORT       默认 3081
 *   XWECHAT_WEB_PUBLIC_DIR     默认 <repo>/web/public
 *   XWECHAT_WEB_CLIENT_DIR     默认 <repo>/web/dist/client
 */

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 3082;
const DEFAULT_GATEWAY_HOST = '127.0.0.1';
const DEFAULT_GATEWAY_PORT = 3081;

async function main(): Promise<number> {
  const host = process.env['XWECHAT_WEB_HOST'] ?? DEFAULT_HOST;
  const port = readPort(
    process.env['XWECHAT_WEB_PORT'],
    DEFAULT_PORT,
    'XWECHAT_WEB_PORT',
  );
  if (typeof port === 'string') {
    process.stderr.write(`${port}\n`);
    return 2;
  }

  const gatewayHost =
    process.env['XWECHAT_GATEWAY_HOST'] ?? DEFAULT_GATEWAY_HOST;
  const gatewayPort = readPort(
    process.env['XWECHAT_GATEWAY_PORT'],
    DEFAULT_GATEWAY_PORT,
    'XWECHAT_GATEWAY_PORT',
  );
  if (typeof gatewayPort === 'string') {
    process.stderr.write(`${gatewayPort}\n`);
    return 2;
  }

  const root = findRepoRoot();
  const publicDir =
    process.env['XWECHAT_WEB_PUBLIC_DIR'] ?? path.join(root, 'web', 'public');
  const clientDir =
    process.env['XWECHAT_WEB_CLIENT_DIR'] ??
    path.join(root, 'web', 'dist', 'client');

  if (!existsSync(path.join(publicDir, 'index.html')))
    process.stderr.write(
      `warning: ${path.join(publicDir, 'index.html')} not found\n`,
    );
  if (!existsSync(path.join(clientDir, 'main.js')))
    process.stderr.write(
      `warning: ${path.join(clientDir, 'main.js')} not found; run npm run build:web\n`,
    );

  if (!isLoopback(host))
    process.stderr.write(
      `warning: ${host} is not loopback; the bridge has no TLS and trusts Origin checks for browser clients\n`,
    );

  const server = await createBridgeServer({
    host,
    port,
    gatewayHost,
    gatewayPort,
    publicDir,
    clientDir,
  });
  if (typeof server === 'string') {
    process.stderr.write(`cannot listen on ${host}:${port}: ${server}\n`);
    return 2;
  }

  process.stdout.write(
    `web bridge listening on http://${host}:${server.port}\n`,
  );
  process.stdout.write(
    `web bridge gateway target ${gatewayHost}:${gatewayPort}\n`,
  );

  const stop = (): void => {
    void server.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  return 0;
}

function readPort(
  raw: string | undefined,
  fallback: number,
  name: string,
): number | string {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535)
    return `invalid ${name}: ${raw}`;
  return value;
}

function isLoopback(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

/** dist/web.js 在 dist/，tsx 直接跑时在 web/server/；都向上找到有 web/public 的目录。 */
function findRepoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(path.join(dir, 'web', 'public', 'index.html'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

void main().then((code) => {
  process.exitCode = code;
});
