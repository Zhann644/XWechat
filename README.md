# xwechat

文件式存储内核 + 客户端 gateway。

> 现状：内核、`AccountStore`（SQLite，游客 token / 注册 / 登录 / 会话）、gateway 的转发与
> continue 捕获已就绪；聊天业务还没写。

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/kernel/` | 内核：路径、registry、fd 句柄、并发排序、CLI、socket 服务端/客户端 |
| `src/kernel/main.ts` | 内核入口，构建成 `dist/kernel.js`；`index.ts` 是纯库出口 |
| `src/kernel/sqlite.ts` | 给 vm 里的 store 提供 `DatabaseSync`（`@kernel/sqlite`） |
| `src/gateway/` | 客户端网关，构建成 `dist/gateway.js`：只转发 + 捕获 continue |
| `src/stores/` | `FsStore`（前缀路由）、`AccountStore`（游客 token、账号、会话） |
| `tests/` | `node:test` 单测与端到端测试 |

## 快速开始

```sh
npm install
npm run build
npm run start:kernel
```

内核终端里挂上 store：

```
> mkst FsStore /
mounted FsStore at /
> mkst AccountStore /account
mounted AccountStore at /account
```

另开一个终端：

```sh
npm run start:gateway
# gateway listening on 127.0.0.1:3081
```

账号与 session 默认落在 `./xwechat.db`（SQLite），可用 `XWECHAT_DB` 指定路径。

## 统一身份

gateway 和 kernel 都用 kernel 的 `Credential`：

```ts
type Credential = { readonly uid: string; readonly token: string };
```

- token 是身份的唯一依据：AccountStore 从 token 反查当前 uid/游客身份，
  `Credential.uid` 只作参考，客户端填错 uid 也不会变成别人；
- 没有登录时 token 是游客 token，uid 为空；
- 登录/注册后同一个 token 被“转正”，绑定到 uid；
- `StoreHandle` 会记录 `open` 时的 Credential，continue / logout 靠它拿 token。

## token 与认证节点

| 节点 | 读写 | 输入 | 行为 |
| --- | --- | --- | --- |
| `/account/token` | 只读 | — | 发一个 ULID 游客 token，记录在 account 0 的 `guest_tokens` 里 |
| `/account/register` | 只写（游客） | `{ uid, password }` | 建号并把游客 token 转正 |
| `/account/login` | 只写（游客） | `{ uid, password }` | 校验密码并把游客 token 转正 |
| `/account/continue` | 只读 | — | 按 open 时的 token 返回 `{ uid, token, guest, expiresAt }` 并续期 |
| `/account/<uid>/password` | 只写（本人） | 新密码 | 改密码；**不吊销已有 token** |
| `/account/<uid>/logout` | 只写（本人） | 任意 | 吊销 open 时 Credential 里的那一个 token |

规则：

- 游客 token：10 分钟滑动过期；能读写公开字段（board / nickname），能列账号目录；
- 登录后：token 变成 session，30 天滑动过期，权限按 uid 走；
- 不区分临时/普通 token 的“类型”：它们就是同一条 token，只是游客态 / 已登录态；
- token 是 ULID；库里只存 `SHA-256`；
- 密码 scrypt + 随机盐；空密码不能注册/登录；
- 改密码不踢已有 token；改 uid（rename）会删掉该账号全部 session；
- `mkdir` 已禁用；账号只能由 `register` 创建；
- account `0` 是游客 token 登记处，隐藏，不能登录/改名/删除。

游客权限沿用最初的设计：`board`、`nickname` 公开可读，`board` 公开可写，
`email` / `selfspace` / `password` / `logout` / `rename` / `rmdir` 只给本人。

## 客户端流程

1. `read /account/token`（不带身份）→ `{ token }`
2. 用游客身份 `{ uid: '', token }` 调接口
3. 注册：`write /account/register` `{ uid, password }`
   登录：`write /account/login` `{ uid, password }`
4. 同一个 token 被转正；`read /account/continue` 返回 `{ uid, token, guest: false }`
5. 之后正常访问 `/account/<uid>/...`

## gateway

gateway 只有一种帧：

```json
{"kind":"call","id":"1","credential":{"uid":"","token":"..."},"request":{...}}
```

- `credential` 可选；没带就用这条连接缓存的身份，再没有就用空身份；
- gateway 不判断权限，只把 Credential 补进 `open` / `rename` / `unlink` / `getattr` /
  `mkdir` / `rmdir` 的第一个参数，其余原样转发；
- **捕获 continue**：客户端读 `/account/continue` 时，gateway 解析返回的
  `{ uid, token }` 并缓存成连接身份；之后的 call 可以省略 `credential`；
- 没有 login / hello 帧，也没有 fd 白名单；`continue` 的鉴权完全在 AccountStore。

## store 契约

见 `src/kernel/store.ts`。要点：

- 方法全部异步，返回 `StoreResult<T>`（`ok` / `error`），不抛异常；
- 数据一律 `Uint8Array`，文本由调用方编解码；
- 路径是 `StorePath`：`relative` 给业务看，`absolute` 给路由和 fd 用；
- `open` 拿 `fd`，`read` / `write` / `readdir` 用 `fd`，`close` 释放；
- 身份是 `Credential`（uid + token）；`StoreHandle` 保存 open 时的 Credential；
- 权限由各 store 自己判定，路由层不管。

`FsStore` 挂在根上时是 master：按最长前缀把调用分发给更深挂载的 store，并把挂载点的祖先合成为目录。

## 测试

```sh
npm test           # 单测 + 端到端
npm run test:unit  # 只跑 tests/unit，直接对源码
npm run test:e2e   # 先 npm run build，再真起 dist/kernel.js 与 dist/gateway.js
```

端到端覆盖：游客 token → register 转正 → continue → 游客公开字段 → login 转正 →
gateway 捕获 continue 后免 credential 调用 → logout 精确吊销 → 密码错误保持游客。

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `XWECHAT_SOCKET` | kernel unix socket 路径，默认 `/tmp/xwechat-kernel.sock` |
| `XWECHAT_DB` | AccountStore 的 SQLite 路径，默认 `./xwechat.db` |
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

- gateway 到客户端还是明文 TCP，token 在线上裸奔，上生产前必须 TLS/WSS；
- 没有登录限流；guest/session 都只靠滑动过期，没有 refresh token；
- token 用 ULID（时间有序 + 随机后缀）；如果要求更强不可猜性，可以换 32 字节随机；
- `logout` 只吊销 Credential 里那个 token；当前连接的下一次调用会因为 token 失效被拒；
- SQLite 用的是同步 API，单进程；多进程部署需要换共享数据库；
- 还没有聊天业务（消息、会话、好友、群组）与前端。
