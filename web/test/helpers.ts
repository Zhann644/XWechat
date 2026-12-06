import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBridgeServer } from '../server/bridge';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

export type Stack = {
  readonly bridgePort: number;
  readonly gatewayPort: number;
  readonly logs: string[];
  readonly dir: string;
  stop(): Promise<void>;
};

export async function startStack(): Promise<Stack> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-web-'));
  const socketPath = path.join(dir, 'kernel.sock');
  const dbPath = path.join(dir, 'accounts.db');
  const groupsDir = path.join(dir, 'groups');

  let kernelOutput = '';
  const kernel = spawn(
    process.execPath,
    [
      '--experimental-vm-modules',
      '--no-warnings=ExperimentalWarning',
      'dist/kernel.js',
    ],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        XWECHAT_SOCKET: socketPath,
        XWECHAT_DB: dbPath,
        XWECHAT_GROUPS_DIR: groupsDir,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  kernel.stdout.setEncoding('utf8');
  kernel.stderr.setEncoding('utf8');
  kernel.stdout.on('data', (chunk: string) => {
    kernelOutput += chunk;
  });
  kernel.stderr.on('data', (chunk: string) => {
    kernelOutput += chunk;
  });

  await waitFor(() => fs.existsSync(socketPath), 'kernel socket');
  kernel.stdin.write('mkst FsStore /\n');
  kernel.stdin.write('mkst AccountStore /account\n');
  kernel.stdin.write('mkst GroupStore /group\n');
  await waitFor(
    () =>
      kernelOutput.includes('mounted AccountStore at /account') &&
      kernelOutput.includes('mounted GroupStore at /group'),
    'stores mounted',
  );

  let gatewayOutput = '';
  const gateway = spawn(process.execPath, ['dist/gateway.js'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      XWECHAT_SOCKET: socketPath,
      XWECHAT_GATEWAY_HOST: '127.0.0.1',
      XWECHAT_GATEWAY_PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  gateway.stdout.setEncoding('utf8');
  gateway.stderr.setEncoding('utf8');
  gateway.stdout.on('data', (chunk: string) => {
    gatewayOutput += chunk;
  });
  gateway.stderr.on('data', (chunk: string) => {
    gatewayOutput += chunk;
  });

  await waitFor(
    () => /gateway listening on 127\.0\.0\.1:\d+/.test(gatewayOutput),
    'gateway listening',
  );
  const match = /gateway listening on 127\.0\.0\.1:(\d+)/.exec(gatewayOutput);
  assert.ok(match);
  const gatewayPort = Number(match[1]);

  const logs: string[] = [];
  const bridge = await createBridgeServer({
    host: '127.0.0.1',
    port: 0,
    gatewayHost: '127.0.0.1',
    gatewayPort,
    publicDir: path.join(repoRoot, 'web/public'),
    clientDir: path.join(repoRoot, 'web/dist/client'),
    log: (line) => {
      logs.push(line);
    },
  });
  if (typeof bridge === 'string') assert.fail(`bridge: ${bridge}`);

  let stopped = false;
  return {
    bridgePort: bridge.port,
    gatewayPort,
    logs,
    dir,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      await bridge.close();
      gateway.kill('SIGKILL');
      kernel.kill('SIGKILL');
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function waitFor(
  check: () => boolean,
  label: string,
  timeout = 15000,
): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout)
      assert.fail(`timeout waiting for ${label}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
}
