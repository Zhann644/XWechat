import os from 'node:os';
import path from 'node:path';
import * as bufferModule from 'node:buffer';
import * as cryptoModule from 'node:crypto';
import * as fsModule from 'node:fs';
import * as nodePathModule from 'node:path';
import { env as processEnv } from 'node:process';
import * as utilModule from 'node:util';
import chokidar from 'chokidar';
import { monotonicFactory, ulid } from 'ulid';
import { ModuleGraph, ModuleExports } from '@utils/module-graph';

import { Kernel } from '@kernel/kernel';
import { Path } from '@utils/path';
import { DatabaseSync } from './sqlite';
import { KernelServer } from '@transport/server';
import { StoreConstructor } from '@kernel/store-utils';
import type { Store } from '@kernel/store';
import { initLogger } from './cli';
import * as credModule from '@utils/cred';
import * as kernelModule from '@kernel/kernel';
import * as pathModule from '@utils/path';
import * as storeRouterModule from '@std/route';
import * as storeUtils from '@kernel/store-utils';
import { StoreHandle } from '@std/fd';
import * as storesRuntime from '@stores/runtime';

/**
 * 可执行入口：交互终端 + unix socket 服务端 + stores 热重载。
 * 构建产物是 dist/kernel.js（见 tsup.config.ts 的 kernel 入口）。
 * 库的公开出口在 index.ts，这里不导出任何东西，避免 import 时带出副作用。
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
      StoreHandle,
    },
  ],
  ['@stores/runtime', storesRuntime],
  ['@kernel/store-utils', storeUtils],
  ['ulid', { ulid, monotonicFactory }],
  // stores 里用到的 Node 内置模块：esbuild 会把 node:xxx 归一成裸名，
  // vm 的模块图只认这里显式提供的键。
  ['buffer', bufferModule],
  ['crypto', cryptoModule],
  ['fs', fsModule],
  ['path', nodePathModule],
  ['process', { env: processEnv }],
  ['util', utilModule],
  ['@kernel/sqlite', { DatabaseSync }],
]);

const storeKernel = new Kernel(storesRuntime.root);
storesRuntime.root.attachKernel(storeKernel);

const logger = storeKernel.logger;

const modulePath = path.resolve(import.meta.dirname, 'stores.js');

/** 当前这份 stores 模块的命名空间（换了图就是新的一份）。 */
let storesApi: ModuleExports | undefined = await reloadStores(modulePath);

/**
 * 重载：换一张新的模块图（旧图的模块对象没人引用后随 GC 消失），
 * 再把已挂载的 store 就地换成新代码的实例。
 */
async function reloadStores(file: string): Promise<ModuleExports | undefined> {
  const loaded = await new ModuleGraph(storeExternals).load(file);
  if (typeof loaded !== 'object') {
    logger.emit('log', 'warn', `load stores failed: ${loaded}`);
    return undefined;
  }

  const notes = await storeKernel.commit(() => {
    const remounted = remount(storesOf(loaded));
    return [...remounted];
  });
  logger.emit(
    'log',
    'info',
    `stores reloaded: ${notes.length === 0 ? 'nothing mounted' : notes.join(', ')}`,
  );
  return loaded;
}

/** 从热重载模块里取 store 类列表；取不到返回 undefined。 */
function loadedStores(): StoreConstructor[] | undefined {
  if (storesApi === undefined) return undefined;
  const stores = storesOf(storesApi);
  return stores;
}

/** 已挂载的 store 换成同名的新类实例；类没了的就卸载。 */
function remount(stores: readonly StoreConstructor[]): string[] {
  const byName = new Map(
    stores.map((StoreClass) => [StoreClass.name, StoreClass]),
  );
  const notes: string[] = [];

  for (const mount of storesRuntime.root.list()) {
    const prefixPath = mount.prefix;
    const store = mount.store;
    const name = store.constructor.name;
    const StoreClass = byName.get(name);

    if (StoreClass === undefined) {
      disposeStore(store);
      storesRuntime.root.unmount(prefixPath);
      notes.push(`-${prefixPath.toString()} (${name} gone)`);
      continue;
    }

    // 旧句柄指向旧实例的语义，换代码后一律作废。
    disposeStore(store);
    storesRuntime.root.unmount(prefixPath);
    storesRuntime.root.mount(prefixPath, new StoreClass(storeKernel));
    notes.push(`${prefixPath.toString()} (${name})`);
  }

  return notes;
}

/** 有 dispose 的 store（比如占着 SQLite 连接的）在卸载/热重载时释放掉。 */
function disposeStore(store: Store): void {
  const disposable = store as unknown as { dispose?: () => void };
  disposable.dispose?.();
}

function storesOf(api: ModuleExports): StoreConstructor[] {
  const stores: unknown = api['stores'];
  return Array.isArray(stores) ? (stores as StoreConstructor[]) : [];
}

async function runCommand(cmd: string, args: string[]) {
  switch (cmd) {
    case 'ls':
      if (args.length !== 0) {
        logger.emit('result', 'fatal', 'ls command takes no arguments');
        break;
      }
      {
        const stores = loadedStores();
        if (stores === undefined) {
          logger.emit('result', 'fatal', 'stores module not found');
          break;
        }
        const storeNames: string[] = [];
        stores.forEach((store) => storeNames.push(store.name));
        logger.emit('result', 'info', `${storeNames.join('\t')}`);
        break;
      }
    case 'mkst': {
      if (args.length !== 2) {
        logger.emit('result', 'fatal', 'mkst command takes 2 arguments');
        break;
      }
      const [storeName, prefixArg] = args as [string, string];
      const stores = loadedStores();
      if (stores === undefined) {
        logger.emit('result', 'fatal', 'stores module not found');
        break;
      }
      const StoreClass = stores.find((store) => store.name === storeName);
      if (StoreClass === undefined) {
        logger.emit('result', 'fatal', `store not found: ${storeName}`);
        break;
      }
      const prefix = Path.from(prefixArg);
      if (prefix === undefined) {
        logger.emit('result', 'fatal', 'store path is invalid');
        break;
      }
      // 挂载是结构变更：走 commit，等在途调用收尾后再换 registry，避免半截状态。
      const failure = await storeKernel.commit(() => {
        if (storesRuntime.root.get(prefix) !== undefined)
          return `${prefix.toString()} is already mounted, rmst it first`;

        storesRuntime.root.mount(prefix, new StoreClass(storeKernel));
        return undefined;
      });
      if (failure !== undefined) {
        logger.emit('result', 'fatal', failure);
        break;
      }
      logger.emit(
        'result',
        'info',
        `mounted ${storeName} at ${prefix.toString()}`,
      );
      break;
    }
    case 'lsst':
      if (args.length !== 0) {
        logger.emit('result', 'fatal', 'lsst command takes no arguments');
        break;
      }
      {
        // 只有 prefix 看不出挂的是什么，带上 store 类名。
        const mounts: string[] = [];
        for (const mount of storesRuntime.root.list())
          mounts.push(
            `${mount.prefix.toString()}\t${mount.store.constructor.name}`,
          );
        logger.emit(
          'result',
          'info',
          mounts.length === 0 ? '(empty)' : mounts.join('\n'),
        );
        break;
      }
    case 'rmst': {
      if (args.length !== 1) {
        logger.emit('result', 'fatal', 'rmst command takes 1 argument');
        break;
      }
      const prefix = Path.from(args[0] as string);
      if (prefix === undefined) {
        logger.emit('result', 'fatal', 'path is invalid');
        break;
      }
      // 卸载同样是结构变更；顺便把该前缀名下的句柄一起作废。
      const report = await storeKernel.commit(() => {
        const mounted = storesRuntime.root.get(prefix);
        if (mounted === undefined)
          return { failure: `${prefix.toString()} is not mounted` };

        disposeStore(mounted);
        const removed = storesRuntime.root.unmount(prefix);
        return {
          failure: removed.ok ? undefined : removed.error,
          dropped: removed.ok ? removed.value : 0,
        };
      });
      if (report.failure !== undefined) {
        logger.emit('result', 'fatal', report.failure);
        break;
      }
      const warn = prefix.isRoot
        ? '\nroot store removed, invoke will fail until something is mounted at /'
        : '';
      logger.emit(
        'result',
        prefix.isRoot ? 'warn' : 'info',
        `unmounted ${prefix.toString()}, dropped ${report.dropped} handle(s)${warn}`,
      );
      break;
    }
    case 'help':
      logger.emit(
        'result',
        'info',
        [
          'ls             列出可用的 store 类',
          'mkst <Class> <prefix>  挂载（已有则先 rmst）',
          'lsst           列出已挂载的前缀',
          'rmst <prefix>  卸载并作废该前缀下的句柄',
          'help           这句',
          'exit           退出（Ctrl+C 也可以）',
        ].join('\n'),
      );
      break;
    case 'exit':
    case 'quit':
      process.exit(0);
      break;
    default:
      logger.emit('result', 'fatal', `unknown command: ${cmd}`);
      break;
  }
}

initLogger(logger, runCommand);

const watcher = chokidar.watch(modulePath, {
  persistent: true,
  ignoreInitial: true,
});

watcher
  .on('change', async (file) => {
    const next = await reloadStores(modulePath);
    if (next === undefined) {
      logger.emit('log', 'warn', `${file} changed, keeping previous stores`);
      return;
    }
    logger.emit('log', 'info', `${file} reloaded`);
  })
  .on('unlink', (file) => {
    storesApi = undefined;
    // 只有带 --expose-gc 启动时 global.gc 才存在；没有就交给 GC 自己判断。
    global.gc?.();
    logger.emit('log', 'warn', `${file} deleted, stores unloaded`);
  });

const socketPath =
  process.env['XWECHAT_SOCKET'] ??
  path.join(os.tmpdir(), 'xwechat-kernel.sock');

/**
 * 给其他进程用的调用通道：gateway 通过它发 store 调用。
 * 起不来也不影响交互终端，只是没有外部通道。
 */
const server = await KernelServer.create(socketPath, storeKernel);
if (!(server instanceof KernelServer)) {
  logger.emit('log', 'fatal', `server create error: ${server}`);
  process.exit(1);
}
process.on('exit', () => server.close());
