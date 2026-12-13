import os from 'node:os';
import path from 'node:path';
import { KernelClient } from '@transport/client';
import { startDetached } from '@utils/daemon';
import { GatewayServer } from './server';

/**
 * gateway 入口：先连 kernel 的 unix socket，再监听客户端。
 *
 * 用法: node dist/gateway.js
 * 环境变量:
 *   XWECHAT_SOCKET         kernel unix socket，默认 /tmp/xwechat-kernel.sock
 *   XWECHAT_GATEWAY_HOST   监听地址，默认 127.0.0.1
 *   XWECHAT_GATEWAY_PORT   监听端口，默认 3081；0 表示系统分配
 */

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 3081;

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

async function main(): Promise<number> {
  if (process.argv.includes('--daemon'))
    return startDetached(
      process.argv.slice(1).filter((arg) => arg !== '--daemon'),
    );

  const socketPath =
    argValue('--socket') ??
    process.env['XWECHAT_SOCKET'] ??
    path.join(os.tmpdir(), 'xwechat-kernel.sock');
  const host = process.env['XWECHAT_GATEWAY_HOST'] ?? DEFAULT_HOST;
  const rawPort = process.env['XWECHAT_GATEWAY_PORT'] ?? `${DEFAULT_PORT}`;
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`invalid XWECHAT_GATEWAY_PORT: ${rawPort}\n`);
    return 2;
  }

  const client = await KernelClient.connect(socketPath);
  if (typeof client === 'string') {
    process.stderr.write(
      `cannot connect to kernel at ${socketPath}: ${client}\n`,
    );
    return 2;
  }

  const server = await GatewayServer.create({ client, host, port });
  if (typeof server === 'string') {
    process.stderr.write(`cannot listen on ${host}:${port}: ${server}\n`);
    client.close();
    return 2;
  }

  process.stdout.write(`gateway listening on ${host}:${server.port}\n`);

  const stop = () => {
    server.close();
    client.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  return 0;
}

void main().then((code) => {
  process.exitCode = code;
});
