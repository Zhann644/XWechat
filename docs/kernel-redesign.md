# Kernel / std / utils 分层设计

> 状态：设计定稿，不动代码。
>
> 目标：Kernel 保持小巧；Store 契约和 watch 留在 kernel；fd/mount/route/registry 这些管理器放 std；通用类型放 utils；业务组装放 stores。

## 1. 分层

```text
kernel      Store 契约 + Kernel + watch
std         fd / mount / route / registry 管理器
utils       Path / Credential / Bytes / wire / 通用工具
transport   KernelServer / KernelClient / 帧
host        main / CLI / SQLite / 热重载
stores      业务 store + 模块级管理器实例
```

依赖方向：

```text
kernel    → utils
std       → kernel + utils
transport → kernel + utils
stores    → kernel + std + utils
host      → kernel + std + transport + stores + utils
```

## 2. 目录

```text
src/kernel/
  kernel.ts
  store/
    contract.ts   Store 接口
    request.ts    StoreCallRequest
    result.ts     StoreResult / StoreError / StoreCallResult
    fd.ts         StoreFd
    path.ts       StorePath
    options.ts    StoreOptions / ReadOptions / ReadDirOptions / WriteOptions
    watch.ts      WatchEvent / WatchOptions / WatchSink / WatchRecord 类型
  index.ts

src/std/
  fd.ts           FdTable / StoreHandle
  mount.ts        MountStore / MountTable
  route.ts        StoreRouter
  registry.ts     Registry（如果保留）

src/utils/
  path.ts         Path
  cred.ts         Credential
  bytes.ts        Bytes
  wire.ts         toWire / fromWire
  pagination.ts   readdirPage
  io-emitter.ts   IOEmitter

src/transport/
  server.ts       KernelServer
  client.ts       KernelClient
  frame.ts        StoreNetFrame

src/host/
  main.ts         kernel 入口
  cli.ts          交互命令
  reload.ts       热重载
  sqlite.ts       SQLite 适配

src/stores/
  runtime.ts      FdTable / MountStore 单例
  index.ts        创建并挂载业务 store
  account.ts
  group.ts
```

## 3. Kernel

```ts
class Kernel {
  constructor(root: Store);

  invoke(call: StoreCallRequest): Promise<StoreCallResult>;
  commit<T>(fn: () => T | Promise<T>): Promise<T>;

  watch(request: WatchRequest, sink: WatchSink): Promise<StoreCallResult>;
  closeWatch(fd: StoreFd): Promise<StoreCallResult>;
  closeWatches(store: Store): Promise<void>;
  publish(store: Store, event: StoreEvent): void;
  bindWatchPath(store: Store, prefix: Path): void;
}
```

Kernel 内部：

```ts
private readonly watches = new Map<StoreFd, WatchRecord>();
private readonly watchPaths = new Map<Store, Path>();
```

Kernel 不负责：

- fd 表
- mount 表
- route
- registry
- transport
- CLI / SQLite / 热重载

Kernel 只持有根 `Store` 和 watch 表。

## 4. Store

```ts
interface Store {
  open(cred, path, options): Promise<StoreResult<StoreFd>>;
  read(fd, options): Promise<StoreResult<Bytes>>;
  write(fd, data, options): Promise<StoreResult<void>>;
  readdir(fd, options): Promise<StoreResult<string[]>>;
  close(fd): Promise<StoreResult<void>>;

  rename(cred, from, to): Promise<StoreResult<void>>;
  unlink(cred, path): Promise<StoreResult<void>>;
  getattr(cred, path): Promise<StoreResult<StoreStat>>;
  mkdir(cred, path): Promise<StoreResult<void>>;
  rmdir(cred, path): Promise<StoreResult<void>>;

  watch(cred, path, options): Promise<StoreResult<StoreFd>>;
}
```

约束：

- 没有 `registry` 属性；
- 没有 `kernel` 属性；
- 构造器统一 `constructor(kernel: Kernel)`；
- Store 的 fd 从 `stores/runtime.ts` 导入的管理器创建；
- Store 的 watch 只做权限检查和 fd 创建，订阅由 Kernel 登记。

## 5. stores 模块

### 5.1 一个 stores 模块配一个 kernel

```ts
// stores/runtime.ts
import { FdTable } from '@std/fd';
import { MountStore } from '@std/mount';

export const fd = new FdTable();
export const root = new MountStore(fd);
```

```ts
// stores/index.ts
import { root } from './runtime';
import { AccountStore } from './account';
import { GroupStore } from './group';

export function mountStores(kernel: Kernel): void {
  root.mount('/account', new AccountStore(kernel));
  root.mount('/group', new GroupStore(kernel));
}

export { root };
```

启动：

```ts
const kernel = new Kernel(root);
mountStores(kernel);
```

一个进程一个 stores 模块、一个 fd 表、一个 root、一个 kernel。

### 5.2 Store 使用 fd

```ts
import { fd } from './runtime';

class AccountStore {
  constructor(private readonly kernel: Kernel) {}

  async open(...) {
    const handle = fd.create(...);
  }
}
```

Kernel 不知道 `fd` 的存在。

## 6. 挂载

`MountStore` 在 std，是根 Store：

```ts
root.mount('/account', account);
root.mount('/group', group);
```

- MountStore 负责最长前缀、祖先目录合成、卸载 fd drop；
- Kernel 只调用 `root`，不知道 mount 表；
- 不再有 `new Registry()`、`getMaster()`、`mkst FsStore /`；
- FsStore 是业务层问题，不在 kernel 设计内。

挂载时 MountStore 调用：

```ts
kernel.bindWatchPath(store, prefix);
```

卸载时：

```ts
await kernel.closeWatches(store);
```

## 7. Watch

Watch 直接内建在 Kernel，不拆 Hub。

### 7.1 订阅流程

```text
KernelServer 收到 watch
  → kernel.watch(request, sink)
  → kernel.invoke(request)
  → root MountStore 路由
  → Store.watch
      权限检查
      fd.create
      返回 fd
  → kernel.watch 登记
      fd → { path, recursive, sink, seq }
  → 返回 fd
```

Store.watch 不维护订阅表。

### 7.2 发布流程

```ts
this.kernel.publish(this, {
  kind: 'created',
  path: `${gid}/messages/${mid}`,
  at: Date.now(),
});
```

Kernel：

- 用 `watchPaths` 把 store-relative 补成绝对路径；
- 匹配 path/recursive；
- 生成 seq；
- 调 sink。

KernelServer 把 sink 写成：

```json
{ "kind": "event", "watch": "<fd>", "event": {...} }
```

KernelClient `onEvent`，gateway 转发到 WebSocket。

### 7.3 路径绑定

- MountStore 挂载时 `kernel.bindWatchPath(store, prefix)`；
- 分段 AccountStore 给内部 shard 绑定同一个公开前缀；
- 卸载时 `kernel.closeWatches(store)`。

## 8. 分段 AccountStore

外部：

```text
/account
/account/<uid>
```

内部：

```ts
class AccountStore {
  private readonly shards: AccountShard[];

  constructor(private readonly kernel: Kernel) {
    this.shards = [new AccountShard(kernel), ...];
    for (const shard of this.shards)
      this.kernel.bindWatchPath(shard, Path.from('/account'));
  }
}
```

- shard 不调用 `mount`；
- MountStore 只看到 `/account`；
- shard 事件由父 store 统一 publish 到 `/account/...`。

## 9. 导出

```text
@kernel          Kernel + Store 契约 + watch 类型
@std/fd          FdTable / StoreHandle
@std/mount       MountStore
@std/route       StoreRouter
@std/registry    Registry
@transport       KernelServer / KernelClient / 帧
@utils/*         Path / Credential / Bytes / wire
@host            main / CLI / reload / SQLite
@stores          mountStores / root
```

## 10. 迁移顺序

1. 把 Store 契约、Result、fd/path/options/watch 类型收回 `src/kernel/store`；
2. Path/Credential/Bytes/wire 移到 utils；
3. fd/mount/route/registry 移到 std；
4. Kernel 内建 watch，删除外部 WatchHub；
5. transport 从 kernel 搬出；
6. host 从 kernel 搬出；
7. stores/runtime + stores/index 接管 fd/root/挂载；
8. Store 构造器改 `(kernel)`；
9. 分段 AccountStore 原型；
10. 收紧导出和 lint 分层。

## 11. 不在本轮范围

- FsStore 的业务行为；
- Web 客户端；
- transport 协议细节；
- SQLite schema；
- 业务权限模型。
