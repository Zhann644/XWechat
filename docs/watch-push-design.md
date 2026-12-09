# Watch Push 设计（审核稿）

> 状态：**后端已实现**（Store.watch、Kernel.publish/watch、KernelServer event、KernelClient.onEvent、gateway 转发）；Web 已接入 watch push。上一版 `readEvent(timeoutMs)` 是长轮询，已回滚。
> 本文只描述真正的事件推送方案，确认后再改接口和业务代码。

## 1. 目标

消息页不再轮询，改为：

```text
Store 发生变更
  → store 调用订阅回调
  → kernel 通过已有 unix socket 主动发 event 帧
  → gateway 转发给对应浏览器 WebSocket
  → 浏览器监听 event，追加/刷新消息
```

没有 `readEvent`，没有定时器轮询。

## 2. 分层拓扑

```text
浏览器
  │ WebSocket /ws
  ▼
gateway
  │ unix socket NDJSON（已有 KernelClient）
  ▼
kernel
  │ 进程内调用
  ▼
Store (GroupStore / AccountStore / ...)
```

关键点：Store 和 kernel 在同一个进程，所以 Store 可以持有回调；回调不能被序列化，
因此 `watch` 是 kernel 特殊处理的调用，不把回调放进普通 JSON 参数。

## 3. Store API

```ts
export type WatchEventKind =
  'created' | 'updated' | 'deleted' | 'renamed' | 'overflow';

export type StoreEvent = {
  readonly kind: WatchEventKind;
  /** 相对当前 store 的路径，Kernel 负责补上挂载前缀 */
  readonly path: string;
  /** rename 的旧路径，同样相对当前 store */
  readonly from?: string;
  /** 服务端毫秒时间戳 */
  readonly at: number;
};

export type WatchOptions = {
  /** 默认 false：path 自身 + 直接子项 */
  readonly recursive?: boolean;
};

interface Store {
  watch(
    cred: Credential,
    path: StorePath,
    options: WatchOptions,
  ): Promise<StoreResult<StoreFd>>;
}
```

`close(fd)` 取消订阅。

注意：`Store.watch` 不接收回调，也不负责事件匹配。它只做：

- 权限检查；
- 创建并登记 watch fd。

事件订阅、路径匹配、推送由 Kernel 统一处理。

## 4. Kernel 暴露的 API

### 4.1 给 Store：发布事件

```ts
type StoreEvent = {
  kind: WatchEventKind;
  path: string; // store-relative
  from?: string;
  at: number;
};

class Kernel {
  publish(store: Store, event: StoreEvent): void;
}
```

Store 在业务变更成功后调用：

```ts
this.kernel.publish(this, {
  kind: 'created',
  path: `${gid}/messages/${mid}`,
  at: Date.now(),
});
```

Kernel 负责：

- 在 registry 中找到 `store` 的挂载前缀；
- 补成绝对路径；
- 匹配所有 watch（路径 + recursive）；
- 给每个 watch 生成 `seq`；
- 调用 kernel 侧保存的 sink。

### 4.2 给 KernelServer：注册 watch

```ts
type KernelWatchSink = (watch: StoreFd, event: WatchEvent) => void;

class Kernel {
  watch(request: WatchRequest, sink: KernelWatchSink): Promise<StoreCallResult>;
  closeWatch(fd: StoreFd): Promise<StoreCallResult>;
  publish(store: Store, event: StoreEvent): void;
}
```

`WatchRequest` 就是普通可序列化的 `{ name: 'watch', args: [cred, path, options] }`，
不需要在 Store 接口里传函数。

Kernel 内部维护：

```ts
type WatchRecord = {
  fd: StoreFd;
  path: string; // absolute
  recursive: boolean;
  sink: KernelWatchSink;
  seq: number;
};
```

`Kernel.watch` 调 `master.watch(...)` 成功后登记 `WatchRecord`，并返回 fd。
`closeWatch` 先删除记录，再调用 store 的 `close(fd)`。

## 5. 当前 KernelServer / KernelClient 能力判断

结论：**传输层支持，本次已补齐 `event` 帧、`KernelClient.onEvent`、KernelServer 主动推送和 gateway 转发。**

- `KernelServer` 和 `KernelClient` 共用一条双向 TCP socket；
- 线上是 NDJSON 帧，服务端完全可以主动写任意帧；
- 但 `KernelServer` 目前只写 `return`，没有主动 `event`；
- `StoreNetFrame` 只有 `hello` / `call` / `return`；
- `KernelClient.dispatch` 只处理 `return`，其他帧直接忽略；
- 所以需要新增 `event` 帧和 `KernelClient.onEvent`，但不需要换传输层。

### KernelServer

- 收到 `watch` 调用时调用 `kernel.watch(request, sink)`；
- `sink` 把事件写成 `event` 帧；
- 记录该连接创建的 watch fd；
- 连接关闭时逐个 `closeWatch`；
- 事件写入 socket 失败时停止该 sink 并清理。

### KernelClient

新增：

```ts
onEvent(listener: (watch: StoreFd, event: WatchEvent) => void): () => void;
```

`dispatch` 识别：

```json
{ "kind": "event", "watch": "<fd>", "event": { ... } }
```

普通 `return` 逻辑不变，pending map 不受事件帧影响。

## 6. Gateway

Gateway 到 kernel 是一个共享 `KernelClient`，到浏览器是多个 WebSocket。

需要：

- `KernelClient` 支持 `onEvent(callback)`；
- gateway 维护：

```text
watch fd → 浏览器 WebSocket 连接
```

- 收到 kernel `event` 帧后，只转发给拥有该 fd 的连接；
- 浏览器 `watch` 成功后登记映射；
- 浏览器 `close(fd)` 或 WebSocket 关闭时：
  - 从映射删除；
  - 调用 kernel `close(fd)`；
- 事件帧格式直接复用：

```json
{ "kind": "event", "watch": "<fd>", "event": { ... } }
```

这不需要新增浏览器请求，也不需要 `readEvent`。

## 7. Store 事件语义

首期只做消息：

```text
watch /group/<gid>/messages
  → created /group/<gid>/messages/<mid>
```

`GroupStore.createMessage` 在消息成功插入后 emit。

后续可扩展：

| 路径                        | 事件                         |
| --------------------------- | ---------------------------- |
| `/group/<gid>/messages`     | 消息 created                 |
| `/group/<gid>/members`      | 成员 created/deleted/updated |
| `/group/<gid>/settings`     | settings updated             |
| `/group/<gid>/invites`      | 邀请 created/deleted         |
| `/group/<gid>/applications` | 申请 created/deleted         |
| `/account/<uid>`            | 资料 updated                 |

权限：

- `watch` 时按路径检查一次读权限；
- 订阅期间使用订阅时的身份；
- 权限被撤销后，不追溯取消已建立订阅；关闭连接/重新 watch 时重新检查。

## 8. 生命周期

### 建立

```text
client → watch(path, options)
gateway → kernel watch(path, options)
kernel → 调 store.watch，登记 fd → sink
kernel → return fd
gateway → 记录 fd → websocket
client → 保存 fd
```

### 推送

```text
store 变更 → kernel.publish(store, event)
→ kernel 匹配 watch、补绝对路径、生成 seq
→ sink(fd, event)
→ kernel event 帧
→ gateway 查 fd → websocket
→ client 收到 event
```

### 关闭

```text
client close(fd)
→ gateway close(fd)
→ kernel.closeWatch(fd)
→ store.close(fd)
```

连接断开：

- gateway 关闭该连接的所有 watch fd；
- kernel 清理对应 sink；
- 客户端不保留 fd。

## 9. 背压与 overflow

事件不能无限堆在 kernel/gateway 内存里。

首期实现：

- KernelServer 收到 store 事件后直接 `socket.write`；
- 没有独立事件队列，依赖 Node socket 缓冲；
- 如果 `socket.write()` 返回 false，当前版本不暂停 store 发布。

后续加固：

- 每个 watch fd 加有界队列；
- socket drain 前暂停发送；
- 超过上限时关闭该 watch，客户端重新拉快照并重新订阅。

## 10. 断线与重连

- 没有历史事件回放；
- WebSocket 断开 → gateway 清理 watch；
- 重连后客户端重新拉快照，再重新 watch；
- 事件只保证“订阅期间尽量送达”，不保证跨断线补偿。

## 11. 客户端

```text
进入消息 tab
  → watch /group/<gid>/messages
  → 保存 fd
  → 监听 event
  → created: 追加消息/刷新当前页
  → 离开 tab/切群/断线: close(fd)
```

没有 `setInterval`，没有 `readEvent`，没有超时重试。

## 12. 测试

### Store

- watch 后 createMessage，`kernel.publish` 被调用；
- close 后不再收到；
- 无权限 watch 失败；
- 非递归不收到更深层事件。

### Kernel

- `watch` 调用返回 fd，并登记到 watcher 表；
- `publish` 后生成绝对路径、seq，并调 sink；
- `closeWatch` 删 watcher 并关闭 store fd；
- 连接断开后 fd 被关闭；
- 事件帧 `watch`/`seq` 正确。

### Gateway

- kernel event 只转发给创建 watch 的 WebSocket；
- 两个连接各自 watch，不串事件；
- 关闭连接清理 fd。

### Web

- 消息页收到 event 后追加/刷新；
- 切群后旧 watch 不再影响新群；
- 断线重连后重新 watch；
- 没有轮询定时器。

## 13. 待确认

1. `overflow` 是发送事件，还是直接关闭 watch？
2. 首期是否只支持 `/group/<gid>/messages`，其余返回 `invalid argument`？
3. 事件 `seq` 放在 store 还是 kernel 生成？
4. `watch` 权限按“订阅时快照”是否可接受？
5. gateway 是单 kernel 连接 + fd 映射，是否保持？
6. 是否需要事件 `updated` 的正文内容，还是只给路径让客户端重读？

## 14. 附：yield / AsyncGenerator 方案评估

### 想法

```ts
watch(cred, path, options): Promise<StoreResult<AsyncIterable<WatchEvent>>>
```

Store 返回一个 async generator，KernelServer 用 `for await` 消费，每次 `yield` 就写一个 event 帧。

### 能解决什么

- 多次返回语义自然；
- 消费方停止时，generator 的 `finally` 可以清理订阅；
- 背压比回调 sink 更自然：`for await` 不消费就不会继续 yield；
- Store 内部不需要手写 `sink` 回调。

### 不能解决什么

- **跨进程仍然需要 event 帧**。`AsyncGenerator` 不能序列化，KernelClient 不可能拿到 Store 进程里的 generator；KernelServer 必须消费后写帧，KernelClient 再还原成事件。
- **Store 接口会出现一个非普通方法**。现有 `Store` 方法都是 `Promise<StoreResult<T>>`，`Kernel.invoke` 也按这个形状转发；watch 返回 generator 后，KernelServer 必须特殊处理，`StoreCallRequest`/`Kernel.invoke` 都要分流。
- **错误形状变复杂**：权限错误可能发生在 `watch` 返回前，也可能发生在 generator 第一次迭代时；需要约定 `StoreResult<AsyncIterable>`，否则调用方无法区分“订阅失败”和“暂时没有事件”。
- **取消语义**要同时管 `fd` 和 iterator：客户端切 tab 需要显式 `close(fd)`；连接断开需要 `iterator.return()`；两套清理路径比现在的 fd + sink 更难测。
- **多 store 路由**仍然要处理：FsStore 要把 generator 从子 store 透传，泛型会泄漏到路由层。

### 结论

yield 方案**可以实现**，但不会减少跨进程协议，也不会消除 event 帧；它只是把“回调 sink”换成“async iterator”，同时给 `Store`/`Kernel.invoke` 增加特殊分支。

在当前代码结构下，**建议保持现有的 `Kernel.publish + KernelServer sink` 方案**：

- Store 保持普通 `Promise<StoreResult>` 形状；
- Kernel 统一做路径匹配和 sink 分发；
- KernelServer 只负责把 sink 写成 event 帧；
- KernelClient 只负责 `onEvent`；
- 事件生命周期由 fd 管理，和现有句柄模型一致。

如果未来要做“同进程消费 watch 流”，可以在 KernelClient 之上再提供 async iterator 适配层，而不是改 Store 契约。
