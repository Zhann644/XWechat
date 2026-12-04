import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { waitFor } from './time';

export type KernelProcess = {
  readonly child: ChildProcess;
  readonly output: () => string;
  stop(): void;
};

/**
 * 起一个真的 dist/kernel.js，等 socket 就绪，挂上 FsStore、AccountStore 和 GroupStore。
 * 调用方负责在结束时 stop() 并删掉 socket 所在目录。
 */
export async function startKernel(
  repoRoot: string,
  socketPath: string,
  dbPath?: string,
): Promise<KernelProcess> {
  let output = '';
  const groupsDir = path.join(
    path.dirname(dbPath ?? socketPath),
    'groups',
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
        ...(dbPath === undefined ? {} : { XWECHAT_DB: dbPath }),
        XWECHAT_GROUPS_DIR: groupsDir,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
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
  child.stdin.write('mkst FsStore /\n');
  child.stdin.write('mkst AccountStore /account\n');
  child.stdin.write('mkst GroupStore /group\n');
  await waitFor(
    () =>
      output.includes('mounted AccountStore at /account') &&
      output.includes('mounted GroupStore at /group'),
    'stores mounted',
  );

  return {
    child,
    output: () => output,
    stop: () => child.kill('SIGKILL'),
  };
}
