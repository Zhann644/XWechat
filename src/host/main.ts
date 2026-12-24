import os from 'node:os';
import path from 'node:path';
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
 * kernel 前台进程：
 * - 加载 stores 模块
 * - 启动 data socket 与 control socket
 * - 不读 stdin，不自动挂载，不提供本地控制台
 * - 由外部进程管理器（Taskify）托管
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
const onMountScript =
  argValue('--on-mount') ??
  argValue('--onmount') ??
  process.env['XWECHAT_ON_MOUNT'];
const onUnmountScript =
  argValue('--on-unmount') ??
  argValue('--onunmount') ??
  process.env['XWECHAT_ON_UNMOUNT'];

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

const storesPath = path.resolve(import.meta.dirname, 'stores.js');

async function main(): Promise<number> {
  const storesGraph = new ModuleGraph(storeExternals);
  const stores = await storesGraph.load(storesPath);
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
  const kernelServer = server;

  const control = await ControlServer.create(controlSocket, kernel, stores);
  if (typeof control === 'string') {
    process.stderr.write(`cannot start control socket: ${control}\n`);
    server.close();
    return 2;
  }
  const controlServer = control;

  process.stdout.write(`kernel data socket: ${dataSocket}\n`);
  process.stdout.write(`kernel control socket: ${controlSocket}\n`);

  let watcher: fsModule.FSWatcher | undefined;
  let reloadTimer: ReturnType<typeof setTimeout> | undefined;
  let reloading = false;
  let reloadPending = false;

  const unmountStores = async (): Promise<boolean> => {
    if (onUnmountScript === undefined) return true;
    const result = await controlServer.runFile(onUnmountScript);
    if (!result.ok) {
      process.stderr.write(`onUnmount failed: ${result.error}\n`);
      return false;
    }
    return true;
  };

  const mountStores = async (): Promise<boolean> => {
    if (onMountScript === undefined) return true;
    const result = await controlServer.runFile(onMountScript);
    if (!result.ok) {
      process.stderr.write(`onMount failed: ${result.error}\n`);
      return false;
    }
    return true;
  };

  function scheduleReload(): void {
    if (reloadTimer !== undefined) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      reloadTimer = undefined;
      void reloadStores();
    }, 120);
  }

  async function reloadStores(): Promise<void> {
    if (reloading) {
      reloadPending = true;
      return;
    }
    reloading = true;
    try {
      const next = await storesGraph.load(storesPath);
      if (typeof next !== 'object') {
        process.stderr.write(`cannot reload stores module: ${next}\n`);
        return;
      }
      if (!(await unmountStores())) return;
      kernelServer.invalidate();
      controlServer.setStores(next);
      if (!(await mountStores())) return;
      process.stdout.write('stores reloaded\n');
    } finally {
      reloading = false;
      if (reloadPending) {
        reloadPending = false;
        scheduleReload();
      }
    }
  }

  if (onMountScript !== undefined) await mountStores();
  if (onMountScript !== undefined && onUnmountScript !== undefined)
    watcher = fsModule.watch(path.dirname(storesPath), (_event, filename) => {
      if (!filename || filename.toString() === path.basename(storesPath))
        scheduleReload();
    });

  const stop = (): void => {
    if (reloadTimer !== undefined) clearTimeout(reloadTimer);
    watcher?.close();
    controlServer.close();
    kernelServer.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  return 0;
}

void main().then((code) => {
  process.exitCode = code;
});
