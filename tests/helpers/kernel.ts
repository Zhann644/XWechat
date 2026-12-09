import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ControlClient } from '@control/client';
import { waitFor } from './time';

export type KernelProcess = {
  readonly child: ChildProcess;
  readonly output: () => string;
  readonly controlSocket: string;
  stop(): void;
};

/**
 * 起一个真的 dist/kernel.js，等 data/control socket 就绪，
 * 再通过 control run 脚本挂上 AccountStore 和 GroupStore。
 */
export async function startKernel(
  repoRoot: string,
  socketPath: string,
  dbPath?: string,
): Promise<KernelProcess> {
  let output = '';
  const dir = path.dirname(dbPath ?? socketPath);
  const groupsDir = path.join(dir, 'groups');
  const controlSocket = path.join(dir, 'control.sock');
  const bootstrap = path.join(dir, 'bootstrap.js');

  fs.writeFileSync(
    bootstrap,
    [
      "const account = new stores.AccountStore(kernel);",
      "stores.root.mount(Path.from('/account'), account);",
      "const group = new stores.GroupStore(kernel);",
      "stores.root.mount(Path.from('/group'), group);",
      'return "mounted";',
      '',
    ].join('\n'),
  );

  const child = spawn(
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
        XWECHAT_CONTROL_SOCKET: controlSocket,
        ...(dbPath === undefined ? {} : { XWECHAT_DB: dbPath }),
        XWECHAT_GROUPS_DIR: groupsDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    output += chunk;
  });

  await waitFor(() => fs.existsSync(socketPath), 'kernel socket');
  await waitFor(
    () => fs.existsSync(controlSocket),
    'kernel control socket',
  );

  const client = await ControlClient.connect(controlSocket);
  if (typeof client === 'string') assert.fail(client);
  try {
    const result = await client.run(bootstrap);
    if (!result.ok) assert.fail(`bootstrap failed: ${result.error}`);
  } finally {
    client.close();
  }

  return {
    child,
    output: () => output,
    controlSocket,
    stop: () => child.kill('SIGKILL'),
  };
}
