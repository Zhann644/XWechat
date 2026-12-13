import { spawn } from 'node:child_process';

/** 以 detached daemon 启动当前入口；父进程立即返回。 */
export function startDetached(args: readonly string[]): number {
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
