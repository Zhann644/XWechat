// kernel 的库出口：纯 barrel，没有副作用。
// 可执行入口是 main.ts（构建成 dist/kernel.js），不要往这里加启动代码。
//
// 这里按「内核 / 路径与身份 / store 契约 / 日志」分组列出全部公开符号，
// 下游（gateway、store 实现、测试）应该只从 @kernel 取东西。

// ----- 内核

export { Kernel } from './kernel';
export { Registry } from './registry';
export { KernelServer } from './server';
export { KernelClient } from './client';
export { StoreRouter } from './store-router';
export type { StoreRouteMatch } from './store-router';
export { initLogger } from './cli';

// ----- 路径与身份

export { Path } from './path';
export { Credential } from './cred';

// ----- store 契约

export type { Store } from './store';
export type {
  StoreType,
  StoreStat,
  StoreConstructor,
  StoreError,
  StoreCallRequest,
  StoreCallFn,
  PathParams,
  StoreRouteHandler,
  StoreRoute,
  StoreCallError,
  WireBytes,
  StoreEvent,
  WatchEvent,
  WatchEventKind,
  WatchOptions,
  KernelWatchSink,
} from './store-utils';
export {
  StoreHandle,
  StoreFd,
  StoreResult,
  StoreCallResult,
  StorePath,
  StoreNetFrame,
  StoreOptions,
  ReadOptions,
  ReadDirOptions,
  readdirPage,
  WriteOptions,
  Bytes,
  toWire,
  fromWire,
} from './store-utils';

// ----- 日志（Kernel.logger 的类型）

export { IOEmitter } from '@utils/io-emitter';
export type { IOEvents } from '@utils/io-emitter';
