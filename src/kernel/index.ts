// kernel 的库出口：纯 barrel，没有副作用。
// 可执行入口是 main.ts（构建成 dist/kernel.js），不要往这里加启动代码。
//
// 这里按「内核 / 路径与身份 / store 契约 / 日志」分组列出全部公开符号，
// 下游（gateway、store 实现、测试）应该只从 @kernel 取东西。

// ----- 内核

export { Kernel } from './kernel';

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
  StoreFd,
  StoreResult,
  StoreCallResult,
  StorePath,
  StoreOptions,
  ReadOptions,
  ReadDirOptions,
  WriteOptions,
  Bytes,
  toWire,
  fromWire,
} from './store-utils';
