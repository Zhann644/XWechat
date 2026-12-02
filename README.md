# xwechat

文件式存储内核 + 客户端 gateway。

> 现状：内核、两个 store、gateway 已就绪；聊天业务还没写。

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/kernel/` | 内核：路径、registry、fd 句柄、并发排序、CLI、socket 服务端/客户端 |
| `src/kernel/main.ts` | 内核入口，构建成 `dist/kernel.js`；`index.ts` 是纯库出口，没有副作用 |
| `src/gateway/` | 客户端网关，构建成 `dist/gateway.js`：握手、身份缓存、补 Credential |
| `src/stores/` | 两个 store：`FsStore`（前缀路由）、`AccountStore`（`/account/<uid>/...`） |
| `tests/` | `node:test` 单测与端到端测试 |

## 快速开始

```sh
npm install
npm run build
npm run start:kernel
```

内核终端里挂上 store：

```
> ls
AccountStore	FsStore
> mkst FsStore /
mounted FsStore at /
> mkst AccountStore /account
mounted AccountStore at /account
> lsst
/	FsStore
/account	AccountStore
```

另开一个终端：

```sh
npm run start:gateway
# gateway listening on 127.0.0.1:3081
```

gateway 通过 `$XWECHAT_SOCKET`（默认 `/tmp/xwechat-kernel.sock`）连内核，再在 `3081` 端口监听客户端。

## gateway 协议

TCP + NDJSON，一行一帧。

1. 客户端先握手：

```json
{"kind":"hello","uid":"alice","token":"..."}
```

成功回 `{"kind":"welcome"}`；失败回 `{"kind":"error","error":"..."}` 并断开。

2. 之后的文件系统请求不再带 uid / token：

```json
{"kind":"call","id":"1","request":{"name":"open","args":[{"absolute":"/account/alice/nickname","relative":"/account/alice/nickname"},{"read":true,"write":false}]}}
```

gateway 用这条连接握手时的身份（uid + token，缓存在连接上）生成 `Credential`，补到 `open` / `rename` / `unlink` / `getattr` / `mkdir` / `rmdir` 的第一个参数；
`read` / `write` / `readdir` / `close` 只用 fd，原样转发。token 只留在 gateway，传给 kernel 的 `Credential` 只有 uid。

3. 回帧：

```json
{"kind":"return","id":"1","result":{"ok":true,"value":{"ok":true,"value":"..."}}}
```

外层 `ok` 表示传输是否成功，内层 `value` 才是 store 的业务结果。

> 当前 `verifyCredential` 一律放行（登录与账号形态未定），只把 uid 包成 `Credential`。

## store 契约

见 `src/kernel/store.ts`。要点：

- 方法全部异步，返回 `StoreResult<T>`（`ok` / `error`），不抛异常；
- 数据一律 `Uint8Array`，文本由调用方编解码；
- 路径是 `StorePath`：`relative` 给业务看，`absolute` 给路由和 fd 用；
- `open` 拿 `fd`，`read` / `write` / `readdir` 用 `fd`，`close` 释放；
- 身份是 `Credential`（当前只含 `uid`）；token 校验在 gateway，store 不看 token；
- 权限由各 store 自己判定，路由层不管。

`FsStore` 挂在根上时是 master：按最长前缀把调用分发给更深挂载的 store，并把挂载点的祖先合成为目录。

## 测试

```sh
npm test           # 单测 + 端到端
npm run test:unit  # 只跑 tests/unit，直接对源码
npm run test:e2e   # 先 npm run build，再真起 dist/kernel.js 与 dist/gateway.js
```

端到端覆盖两条链路：

- kernel：NDJSON 帧走 unix socket，验证挂载、读写、权限、readdir；
- gateway：真起 kernel + gateway，TCP 握手后用「无身份」的请求验证 Credential 补齐。

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `XWECHAT_SOCKET` | kernel unix socket 路径，默认 `/tmp/xwechat-kernel.sock` |
| `XWECHAT_GATEWAY_HOST` | gateway 监听地址，默认 `127.0.0.1` |
| `XWECHAT_GATEWAY_PORT` | gateway 监听端口，默认 `3081`；`0` 表示系统分配 |

## 脚本

| 脚本 | 作用 |
| --- | --- |
| `build` | 构建 `dist/kernel.js`、`dist/gateway.js` 与 `dist/stores.js` |
| `build:kernel` / `build:gateway` / `build:stores` | 单入口构建 |
| `typecheck` | `tsc --noEmit`（含 `tests/`） |
| `lint` | `eslint src tests` |
| `test` / `test:unit` / `test:e2e` | 见上 |
| `format` | prettier |
| `start:kernel` / `start:gateway` | 运行对应入口 |

## 当前限制

- `AccountStore` 的数据只在内存里，重启或 stores 热重载后清空；
- gateway 的 `verifyCredential` 目前一律放行，token 还没有签发与校验；
- 客户端协议还是裸 TCP + NDJSON，WebSocket / HTTP 之后再说；
- 还没有聊天业务（消息、会话、好友、群组）与前端。
