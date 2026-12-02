# xwechat

文件式存储内核：store 契约 + unix socket 调用通道。

> 现状：内核和两个 store 已就绪；聊天业务与 gateway 还没写。

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/kernel/` | 内核：路径、registry、fd 句柄、并发排序、CLI、socket 服务端/客户端 |
| `src/kernel/main.ts` | 可执行入口，构建成 `dist/kernel.js`；`index.ts` 是纯库出口，没有副作用 |
| `src/stores/` | 两个 store：`FsStore`（前缀路由）、`AccountStore`（`/account/<uid>/...`） |
| `tests/` | `node:test` 单测与端到端测试 |

## 快速开始

```sh
npm install
npm run build
npm run start:kernel
```

终端里：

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

内核在 `$XWECHAT_SOCKET`（默认 `/tmp/xwechat-kernel.sock`）监听，其他进程通过这个 socket 发 store 调用。

## 命令行

kernel 交互终端：

| 命令 | 作用 |
| --- | --- |
| `ls` | 列出可用的 store 类 |
| `mkst <Class> <prefix>` | 把 store 挂到前缀 |
| `lsst` | 列出已挂载的前缀 |
| `rmst <prefix>` | 卸载并作废该前缀下的 fd |
| `help` | 帮助 |
| `exit` / `quit` | 退出 |

## store 契约

见 `src/kernel/store.ts`。要点：

- 方法全部异步，返回 `StoreResult<T>`（`ok` / `error`），不抛异常；
- 数据一律 `Uint8Array`，文本由调用方编解码；
- 路径是 `StorePath`：`relative` 给业务看，`absolute` 给路由和 fd 用；
- `open` 拿 `fd`，`read` / `write` / `readdir` 用 `fd`，`close` 释放；
- 身份是 `Credential`（当前只含 `uid`）；token 的签发与校验由 gateway 负责，store 不看 token；
- 权限由各 store 自己判定，路由层不管。

`FsStore` 挂在根上时是 master：按最长前缀把调用分发给更深挂载的 store，并把挂载点的祖先合成为目录。

## 测试

```sh
npm test           # 单测 + 端到端
npm run test:unit  # 只跑 tests/unit，直接对源码
npm run test:e2e   # 先 npm run build，再真起 dist/kernel.js 走 socket
```

端到端测试用 NDJSON 帧走 unix socket，验证「挂载 store → mkdir → open → write → read → 权限拒绝 → readdir」整条链路。

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `XWECHAT_SOCKET` | 内核 unix socket 路径，默认 `/tmp/xwechat-kernel.sock` |

## 脚本

| 脚本 | 作用 |
| --- | --- |
| `build` | 构建 `dist/kernel.js` 与 `dist/stores.js` |
| `build:kernel` / `build:stores` | 单入口构建 |
| `typecheck` | `tsc --noEmit`（含 `tests/`） |
| `lint` | `eslint src tests` |
| `test` / `test:unit` / `test:e2e` | 见上 |
| `format` | prettier |
| `start:kernel` | 运行 `dist/kernel.js` |

## 当前限制

- `AccountStore` 的数据只在内存里，重启或 stores 热重载后清空；
- `Credential` 只有 `uid`，token 鉴权尚未实现，计划放到 gateway；
- 还没有聊天业务（消息、会话、好友、群组）、gateway 与前端。
