import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as bufferModule from 'node:buffer';
import * as cryptoModule from 'node:crypto';
import * as fsModule from 'node:fs';
import * as nodePathModule from 'node:path';
import { env as processEnv } from 'node:process';
import * as utilModule from 'node:util';
import { monotonicFactory, ulid } from 'ulid';
import { ModuleGraph, ModuleExports } from '@utils/module-graph';
import { Kernel } from '@kernel/kernel';
import { DatabaseSync } from './sqlite';
import { KernelServer } from '@transport/server';
import * as credModule from '@utils/cred';
import * as kernelModule from '@kernel/kernel';
import * as pathModule from '@utils/path';
import * as storeRouterModule from '@std/route';
import * as storeUtils from '@kernel/store-utils';
import * as storesRuntime from '@stores/runtime';
import { ControlServer } from '@control/server';

/**
 * kernel daemon：
 * - 加载 stores 模块
 * - 启动 data socket 与 control socket
 * - 不读 stdin，不自动挂载，不提供本地控制台
 */

const storeExternals = new Map<string, ModuleExports>([
  [
    '@kernel',
    {
      ...credModule,
      ...kernelModule,
      ...pathModule,
      ...storeRouterModule,
      ...storeUtils,
    },
  ],
  ['@kernel/store-utils', storeUtils],
  ['@stores/runtime', storesRuntime],
  ['ulid', { ulid, monotonicFactory }],
  ['buffer', bufferModule],
  ['crypto', cryptoModule],
  ['fs', fsModule],
  ['path', nodePathModule],
  ['process', { env: processEnv }],
  ['util', utilModule],
  ['@kernel/sqlite', { DatabaseSync }],
]);

const dataSocket =
  argValue('--socket') ??
  process.env['XWECHAT_SOCKET'] ??
  path.join(os.tmpdir(), 'xwechat-kernel.sock');
const controlSocket =
  argValue('--control-socket') ??
  process.env['XWECHAT_CONTROL_SOCKET'] ??
  path.join(os.tmpdir(), 'xwechat-control.sock');

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

const storesPath = path.resolve(import.meta.dirname, 'stores.js');

function startDaemon(): number {
  const args = [
    ...process.execArgv,
    ...process.argv.slice(1).filter((arg) => arg !== '--daemon'),
  ];
  try {
    const child = spawn(process.execPath, args, {
      detached: true,
      stdio: 'ignore',
      env: process.env,
      cwd: process.cwd(),
    });
    child.unref();
    process.stdout.write(`kernel daemon started pid=${child.pid ?? '?'}\n`);
    process.stdout.write(`kernel data socket: ${dataSocket}\n`);
    process.stdout.write(`kernel control socket: ${controlSocket}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`cannot start kernel daemon: ${String(error)}\n`);
    return 2;
  }
}

async function main(): Promise<number> {
  if (process.argv.includes('--daemon')) return startDaemon();

  const stores = await new ModuleGraph(storeExternals).load(storesPath);
  if (typeof stores !== 'object') {
    process.stderr.write(`cannot load stores module: ${stores}\n`);
    return 2;
  }

  const root = storesRuntime.root;
  const kernel = new Kernel(root);
  root.attachKernel(kernel);

  const server = await KernelServer.create(dataSocket, kernel);
  if (typeof server === 'string') {
    process.stderr.write(`cannot start kernel socket: ${server}\n`);
    return 2;
  }

  const control = await ControlServer.create(controlSocket, kernel, stores);
  if (typeof control === 'string') {
    process.stderr.write(`cannot start control socket: ${control}\n`);
    server.close();
    return 2;
  }

  process.stdout.write(`kernel data socket: ${dataSocket}\n`);
  process.stdout.write(`kernel control socket: ${controlSocket}\n`);

  const stop = (): void => {
    control.close();
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  return 0;
}

void main().then((code) => {
  process.exitCode = code;
});
