import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from './static-server';

/**
 * Web 静态资源服务入口。
 *
 * 浏览器从 /api/config 拿到 gatewayUrl，然后直接连 gateway 的 WebSocket；
 * 这个进程不代理 gateway，也不处理 /ws。
 *
 * 用法: node dist/web.js
 *
 * 环境变量:
 *   XWECHAT_WEB_HOST           默认 127.0.0.1（只监听本机）
 *   XWECHAT_WEB_PORT           默认 3082（不要占用 3080）
 *   XWECHAT_GATEWAY_HOST       写进前端配置，默认 127.0.0.1
 *   XWECHAT_GATEWAY_PORT       写进前端配置，默认 3081
 *   XWECHAT_GATEWAY_URL        可选，完整 WebSocket URL；优先于 host/port
 *   XWECHAT_WEB_PUBLIC_DIR     默认 <repo>/web/public
 *   XWECHAT_WEB_CLIENT_DIR     默认 <repo>/web/dist/client
 */

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 3082;
const DEFAULT_GATEWAY_HOST = '127.0.0.1';
const DEFAULT_GATEWAY_PORT = 3081;

function startDetached(args: readonly string[]): number {
  try {
    const child = spawn(process.execPath, [...process.execArgv, ...args], {
      detached: true,
      stdio: 'ignore',
      env: process.env,
      cwd: process.cwd(),
    });
    child.unref();
    process.stdout.write(`daemon started pid=${child.pid ?? '?'}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`cannot start daemon: ${String(error)}\n`);
    return 2;
  }
}

async function main(): Promise<number> {
  if (process.argv.includes('--daemon'))
    return startDetached(
      process.argv.slice(1).filter((arg) => arg !== '--daemon'),
    );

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

  const rawGatewayUrl = process.env['XWECHAT_GATEWAY_URL'];
  let gatewayUrl: string;
  if (rawGatewayUrl !== undefined && rawGatewayUrl !== '') {
    const normalized = normalizeGatewayUrl(rawGatewayUrl);
    if (normalized === undefined) {
      process.stderr.write(
        `invalid XWECHAT_GATEWAY_URL (expected ws:// or wss://): ${rawGatewayUrl}\n`,
      );
      return 2;
    }
    gatewayUrl = normalized;
  } else {
    if (gatewayPort === 0) {
      process.stderr.write(
        'XWECHAT_GATEWAY_PORT=0 needs XWECHAT_GATEWAY_URL so the browser knows the actual port\n',
      );
      return 2;
    }
    gatewayUrl = buildGatewayUrl(gatewayHost, gatewayPort);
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
      `warning: ${host} is not loopback; the static server has no TLS and gateway Origin checks still apply\n`,
    );

  const server = await createStaticServer({
    host,
    port,
    publicDir,
    clientDir,
    gatewayUrl,
  });
  if (typeof server === 'string') {
    process.stderr.write(`cannot listen on ${host}:${port}: ${server}\n`);
    return 2;
  }

  process.stdout.write(
    `web static server listening on http://${host}:${server.port}\n`,
  );
  process.stdout.write(`web static server gateway websocket ${gatewayUrl}\n`);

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

function normalizeGatewayUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return undefined;
    if (url.pathname === '' || url.pathname === '/') url.pathname = '/ws';
    return url.toString();
  } catch {
    return undefined;
  }
}

function buildGatewayUrl(host: string, port: number): string {
  return `ws://${browserHost(host)}:${port}/ws`;
}

/** 0.0.0.0 / :: 是监听地址，不是浏览器能连的地址。 */
function browserHost(host: string): string {
  if (host === '0.0.0.0') return '127.0.0.1';
  if (host === '::' || host === '::1') return '[::1]';
  if (host.includes(':') && !host.startsWith('[')) return `[${host}]`;
  return host;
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
