# xwechat

文件式存储内核 + 客户端 gateway。

> 现状：内核、`AccountStore`（新的 `state` JSON 模型）、`GroupStore`（群 / 成员 / 消息）、
> gateway 的转发 / 游客 token 捕获 / continue 捕获 / 游客断连 logout，一个可注册、登录、
> 读写账号字段的 CLI 客户端，以及带本地桥接层的 Web 客户端（账号 / 群 / 角色 / 成员 /
> 消息 / 邀请 / 申请）已就绪。

## 目录

| 路径                   | 作用                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/kernel/`          | 内核：路径、registry、fd 句柄、并发排序、CLI、socket 服务端/客户端                                     |
| `src/kernel/main.ts`   | 内核入口，构建成 `dist/kernel.js`；`index.ts` 是纯库出口                                               |
| `src/kernel/sqlite.ts` | 给 vm 里的 store 提供 `DatabaseSync`（`@kernel/sqlite`）                                               |
| `src/gateway/`         | 客户端网关：转发 `call`，捕获游客 token 与 continue                                                    |
| `src/client/`          | 交互式 CLI 客户端，通过 gateway 操作账号                                                               |
| `src/stores/`          | `FsStore`（前缀路由）、`AccountStore`（账号 / 游客 token / session）、`GroupStore`（群 / 成员 / 消息） |
| `web/`                 | Web 客户端：本地桥接层（HTTP + WebSocket）、浏览器 UI、web 测试                                        |
| `docs/`                | 数据模型说明与伪代码                                                                                   |
| `tests/`               | `node:test` 单测与端到端测试                                                                           |

设计文档：

- [docs/account-model.md](docs/account-model.md)
- [docs/account.pseudo.md](docs/account.pseudo.md)
- [docs/node-spec.md](docs/node-spec.md)
- [docs/group-model.md](docs/group-model.md)
- [docs/group-nodes.md](docs/group-nodes.md)
- [docs/group-permissions.pseudo.md](docs/group-permissions.pseudo.md)
- [docs/test-plan.md](docs/test-plan.md)
- [docs/pseudocode.md](docs/pseudocode.md)
- [web/README.md](web/README.md)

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
> mkst GroupStore /group
mounted GroupStore at /group
```

另开一个终端：

```sh
npm run start:gateway
# gateway listening on 127.0.0.1:3081
```

再开一个终端：

```sh
npm run start:client
```

数据默认落在 `./data`：

```text
data/
  accounts.db          # AccountStore
  groups/
    index.db           # 群索引
    00/<gid>.db        # 每群消息库，首次发消息才创建
```

`XWECHAT_DATA_DIR` 可以整体改根目录；`XWECHAT_DB` / `XWECHAT_GROUPS_DIR` 可分别覆盖。
旧库不迁移：旧的 `state(id, data)` 会被丢掉，新建 `state(uid, data)`；
旧的 `accounts` / `sessions` / `guest_tokens` 不再使用。

## CLI 客户端

`src/client/main.ts` 是一个交互式客户端，只走 gateway 的 TCP NDJSON 协议。

```sh
npm run build
npm run start:client
# XWECHAT_GATEWAY_HOST / XWECHAT_GATEWAY_PORT 可覆盖 gateway 地址
```

token 文件（自动 continue）：

```sh
node dist/client.js --token-file ~/.xwechat/token.json
# 或 XWECHAT_TOKEN_FILE=~/.xwechat/token.json
```

- 登录/注册成功后把 `{ uid, token }` 写入该文件，权限 0600；
- 启动时如果文件存在，先读出来调用 `/account/continue`，成功就 `resumed uid=...`；
- `--no-token` 关闭 token 文件；不传参数则不读写任何 token 文件。

支持的命令：

| 命令                                                                                | 作用                                     |
| ----------------------------------------------------------------------------------- | ---------------------------------------- |
| `register <password>`                                                               | 注册，uid 由服务端生成，uxid 稍后设置    |
| `login <uid\|uxid> <password>`                                                      | 登录                                     |
| `whoami`                                                                            | 查看当前 uid（continue 续期）            |
| `get <uxid\|nickname\|email>`                                                       | 读本人字段                               |
| `set <uxid\|nickname\|email> <value>`                                               | 写本人字段                               |
| `passwd <new-password>`                                                             | 改密码                                   |
| `ls`                                                                                | 列出账号 uid                             |
| `logout`                                                                            | 注销当前 token                           |
| `rmaccount`                                                                         | 删除当前账号（群成员会被清理，消息保留） |
| `gcreate`                                                                           | 原子创建群，返回 gid                     |
| `gls` / `gdiscover`                                                                 | 我的群 / 可发现群                        |
| `ginfo <gid>`                                                                       | 群内节点                                 |
| `gget <gid> <name\|gxid\|owner\|settings>`                                          | 读群字段                                 |
| `gname <gid> <name>` / `ggxid <gid> <gxid>`                                         | 改群名 / gxid                            |
| `gsettings <gid> <field> <value>`                                                   | 改 visibility/角色字段                   |
| `gmembers <gid>` / `gmember <gid> <uid>`                                            | 成员列表 / 查角色                        |
| `grole <gid> <uid> <role>` / `gremove <gid> <uid>`                                  | 改已有成员角色 / 移除                    |
| `gowner <gid> <uid>`                                                                | 转让群主                                 |
| `gsend <gid> <body>`                                                                | 发消息                                   |
| `gmsgs <gid> [offset] [limit]` / `gmsg <gid> <mid>`                                 | 消息分页 / 读消息                        |
| `ginvite <gid>` / `ginvs <gid>` / `ginv <gid> <code>` / `grevoke <gid> <code>`      | 邀请码创建/列表/详情/撤销                |
| `gjoin <gid> <code>` / `gapply <gid>`                                               | 兑换邀请 / 申请                          |
| `gapps <gid>` / `gapp <gid> <uid>` / `gapprove <gid> <uid>` / `greject <gid> <uid>` | 申请列表/状态/审批                       |
| `gleave <gid>` / `gdelete <gid>`                                                    | 退出 / 解散                              |
| `help` / `quit`                                                                     | 帮助 / 退出                              |

首次使用：

```text
> register secret
registered uid=01...
> set nickname Alice
nickname updated
> get nickname
nickname=Alice
> ls
accounts: 01...
```

注册只传 password（可选 uxid），uid 由 `AccountStore` 生成；CLI 会在注册后自动读一次
`/account/continue`，拿到生成的 uid 并让 gateway 缓存身份。

群命令的 `<gid>` 参数可以直接输入 gid，也可以输入 gxid；CLI 会先查
`/group/gidof/<gxid>`，查不到再当作 gid。服务端除 gidof 外只认 gid。

## Web 客户端

`web/` 是浏览器客户端和本地桥接层。浏览器不直接连 gateway 的 TCP/NDJSON：

```text
浏览器 ──HTTP 静态资源 / WebSocket JSON──▶ web bridge ──TCP NDJSON──▶ gateway
```

桥接层默认监听 `127.0.0.1:3082`，每条 WebSocket 对应一条 gateway TCP 连接，
所以游客 token 捕获、continue、断连 logout 的语义与 CLI 一致。桥接层只校验帧
形状并转发，token 不写日志；浏览器 token 存在 `sessionStorage`，游客 token 只在
内存。客户端和桥接层都不 import Store 实现，只走 gateway 协议。

```sh
npm run build          # 构建 dist/web.js 和 web/dist/client
npm run start:web      # http://127.0.0.1:3082
# 或开发：npm run dev:web
```

使用前需要先启动 kernel（挂好 store）和 `npm run start:gateway`。详细协议、
安全决策、功能覆盖和测试见 [web/README.md](web/README.md)。

## 数据模型

```ts
type Account = {
  uxid: string; // 辨识标识符，默认空；非空唯一，>10 字符
  nickname: string;
  email: string;
  passwordSalt: string; // base64
  passwordHash: string; // base64
};

type Session = {
  tokenHash: string; // SHA-256(token)
  expiresAt: number;
};

type AccountEntry = {
  uid: string;
  profile: Account;
  sessions: Session[];
};

type Database = {
  empty: AccountEntry;
  accounts: AccountEntry[];
};
```

- 每个 `AccountEntry` 一行：`state(uid TEXT PRIMARY KEY, data TEXT NOT NULL)`；
- `uxid_index(uxid TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE)` 负责 uxid → uid 查找；
- `data` 是 `JSON.stringify(AccountEntry)`，里面也存一份 uid；
- `empty` 也占一行，主键为 `''`；
- 没有 `Auth` 结构体；身份查询直接返回 `AccountEntry` / `Session`；
- 库里只存 token 的 SHA-256，token 原文只给客户端。

## 统一身份

gateway 和 kernel 都用 `Credential`：

```ts
type Credential = { readonly uid: string; readonly token: string };
```

- token 是身份的唯一依据，store 用 token 反查 entry；
- `cred.uid` 用于认证操作的目标账号 / 本人判断；
- 游客：`uid === ''`，token 指向 `empty.sessions`；
- 注册后同一条 token 被“转正”，移到新账号的 `sessions`；
- continue / logout 只从 `StoreHandle.credential` 拿 token。

## 认证节点

| 节点                    | 读写           | 输入     | 行为                                        |
| ----------------------- | -------------- | -------- | ------------------------------------------- |
| `/account/token`        | 只读           | —        | 发 ULID 游客 token，返回 token 文本         |
| `/account/register`     | 只写（游客）   | 密码文本 | 生成 uid、建号，游客 token 转正             |
| `/account/login`        | 只写（游客）   | 密码文本 | 目标只接受 uid，来自 `cred.uid`，校验后转正 |
| `/account/uidof/<uxid>` | 只读           | —        | 返回 uxid 对应的 uid，供客户端登录前解析    |
| `/account/continue`     | 只写（已登录） | —        | 空写入续期；目录子节点 uid/token 只读       |
| `/account/logout`       | 只写           | —        | 删除 `cred.token` 对应的 session            |

规则：

- 游客 10 分钟、登录 30 天，continue 滑动续期；
- token 是 ULID；库里只存 SHA-256；
- uid 由 register 生成，不支持 rename；
- uxid 默认空；非空时必须 >10 字符、唯一，不能和虚拟节点、账号字段名、已有 uid 重复；
- 登录可以用 uid；如果输入的是 uxid，客户端先读 `/account/uidof/<uxid>` 换成 uid，再调 login；
- 游客不能 continue；
- 游客和已登录都可以 logout；
- register 后客户端还不知道 uid，continue 允许 `cred.uid === ''`，
  store 用 token 反查出生成的 uid；不限制“第一次”，token 不可猜即可；游客 entry 仍然拒绝。

## 账号字段

| 路径                      | 读          | 写                                 |
| ------------------------- | ----------- | ---------------------------------- |
| `/account`                | 游客/已登录 | 否（目录）                         |
| `/account/<uid>`          | 游客/已登录 | 否（目录）                         |
| `/account/<uid>/uxid`     | 公开        | 仅本人                             |
| `/account/<uid>/nickname` | 公开        | 仅本人                             |
| `/account/<uid>/email`    | 仅本人      | 仅本人                             |
| `/account/<uid>/password` | 否          | 仅本人（写明文，内部转 hash+salt） |

- 没有 `board`、`selfspace`、`passwordHash` / `passwordSalt` 路径；
- `readdir /account` 返回账号 uid（不含 `empty`）；
- `readdir /account/<uid>` 返回 `['uxid', 'nickname', 'email']`；
- `password` 是虚拟节点，不出现在 readdir；
- `rename`、`mkdir`、`unlink` 一律 `permission denied`；
- `rmdir` 仅本人，删除整个 `AccountEntry`，sessions 随之消失。

## 客户端流程

1. `read /account/token`（无身份）→ token 文本
2. 注册：`write /account/register` 密码文本
   - 用 `{ uid: '', token }`；
   - 不传 uid，uid 由 store 生成；uxid 稍后写入 profile。
3. `write /account/continue` 续期，再读 `/account/continue/uid`、`/account/continue/token`
4. 登录：`write /account/login` 密码文本
   - 如果用户输入的是 uxid，先 `read /account/uidof/<uxid>` 换成 uid；
   - Credential 用 `{ uid: 目标 uid, token: 游客 token }`；
   - 目标从 `cred.uid` 取。
5. 之后 `write /account/continue` 续期；正常访问 `/account/<uid>/...`

## gateway

gateway 只有一种帧：

```json
{"kind":"call","id":"1","credential":{"uid":"","token":"..."},"request":{...}}
```

- `credential` 可选；没带就用这条连接缓存的身份，再没有就用空身份；
- gateway 不判断权限，只把 Credential 补进 `open` / `rename` / `unlink` / `getattr` /
  `mkdir` / `rmdir` 的第一个参数，其余原样转发；
- 捕获 `/account/token` 的 read，记住游客 token；
- 捕获 `/account/continue/uid` / `token` 的 read，缓存 `{ uid, token }`；
- register / login 的 write 成功时标记 `promoted`；
- 游客断连且没有转正时，自动调用 `/account/logout` 删除游客 token；
- 已登录 session 不会在断连时自动删除；
- 没有 login / hello 帧。

## store 契约

见 `src/kernel/store.ts`。要点：

- 方法全部异步，返回 `StoreResult<T>`（`ok` / `error`），不抛异常；
- 数据一律 `Uint8Array`，文本由调用方编解码；
- 路径是 `StorePath`：`relative` 给业务看，`absolute` 给路由和 fd 用；
- `open` 拿 `fd`，`read` / `write` / `readdir` 用 `fd`，`close` 释放；
- `read` 用 `ReadOptions`（字节片）；`readdir` 用独立的 `ReadDirOptions`（offset/limit 分页）；
- `ReadDirOptions.all` 读全部，`ReadDirOptions.page(offset, limit)` 读一页；
- 身份是 `Credential`（uid + token）；`StoreHandle` 保存 open 时的 Credential；
- 权限由各 store 自己判定，路由层不管。

`FsStore` 挂在根上时是 master：按最长前缀把调用分发给更深挂载的 store，并把挂载点的祖先合成为目录。

## 测试

```sh
npm test            # build + 跑 tests/matrix 下的全部测试
npm run test:matrix # 同上
npm run test:probe  # 生成 tests/matrix/.generated/（已 gitignore）的 probe 报告
```

L1 矩阵覆盖 AccountStore / GroupStore 的每个 path × 全部 10 个 action：

```text
open / read / write / readdir / getattr / unlink / rmdir / rename / mkdir / close
```

当前矩阵：Account 1020 个 cell，Group 3600 个 cell，全部由 `cases.ts` 在运行时生成；
probe 报告只写 `tests/matrix/.generated/`，不进 git。

`tests/matrix/tests/matrix.test.ts` 校验权限不变量，`completeness.test.ts` 检查每个 path
不漏 action，`gateway.test.ts` 验证 gateway 的 `/account/verify`、uid=0 拦截和群路径。

## 环境变量

| 变量                     | 作用                                                     |
| ------------------------ | -------------------------------------------------------- |
| `XWECHAT_SOCKET`         | kernel unix socket 路径，默认 `/tmp/xwechat-kernel.sock` |
| `XWECHAT_DATA_DIR`       | 数据根目录，默认 `./data`                                |
| `XWECHAT_DB`             | AccountStore 的 SQLite 路径，默认 `<data>/accounts.db`   |
| `XWECHAT_GROUPS_DIR`     | GroupStore 的根目录，默认 `<data>/groups`                |
| `XWECHAT_TOKEN_FILE`     | CLI 的 token 文件路径，等价于 `--token-file`             |
| `XWECHAT_GATEWAY_HOST`   | gateway 监听地址，默认 `127.0.0.1`                       |
| `XWECHAT_GATEWAY_PORT`   | gateway 监听端口，默认 `3081`；`0` 表示系统分配          |
| `XWECHAT_WEB_HOST`       | Web 桥接层监听地址，默认 `127.0.0.1`                     |
| `XWECHAT_WEB_PORT`       | Web 桥接层端口，默认 `3082`；`0` 表示系统分配            |
| `XWECHAT_WEB_PUBLIC_DIR` | Web 静态 HTML/CSS 目录；默认 `<repo>/web/public`         |
| `XWECHAT_WEB_CLIENT_DIR` | Web 浏览器 JS 目录；默认 `<repo>/web/dist/client`        |

## 脚本

| 脚本                                                               | 作用                                                                   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `build`                                                            | 构建 kernel/gateway/client/web 入口与 `dist/stores.js`，再编译浏览器端 |
| `build:kernel` / `build:gateway` / `build:client` / `build:stores` | 单入口构建                                                             |
| `build:web`                                                        | 构建 `dist/web.js` 和 `web/dist/client`                                |
| `typecheck`                                                        | 根 `tsc --noEmit` + `web/tsconfig.json`                                |
| `lint`                                                             | `eslint src tests web`                                                 |
| `test` / `test:matrix` / `test:web` / `test:probe`                 | 全量测试 / 矩阵测试 / web 桥接与客户端 flow 测试 / probe               |
| `format`                                                           | prettier                                                               |
| `start:kernel` / `start:gateway` / `start:client` / `start:web`    | 运行对应入口（web 默认 <http://127.0.0.1:3082>）                       |
| `dev:web`                                                          | 构建浏览器端后用 tsx 运行桥接层                                        |

## 当前限制

- gateway 到客户端还是明文 TCP，token 在线上裸奔，上生产前必须 TLS/WSS；
- 没有登录限流；
- token 用 ULID；如果要求更强不可猜性，可以换 32 字节随机；
- 游客 token 10 分钟过期；游客断连依赖 gateway 主动 logout，gateway 崩溃时只能等过期；
- SQLite 是同步 API、单进程；多进程部署需要换共享数据库；
- Web 桥接层到 gateway 还是明文 TCP，默认只监听回环地址；没有实时推送（消息/申请需刷新）；
- Web 客户端没有登录限流，消息页是 N+1 读取；生产化前需要收敛这些边界。
