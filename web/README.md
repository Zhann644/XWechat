# xwechat web 客户端

WeChat 风格的浏览器客户端：左侧会话列表、中间聊天区、右侧群信息抽屉。
Web 页面由本地静态服务器提供；页面拿到配置后，**直接连 gateway 的 WebSocket**。
这里没有 TCP 代理层，也没有消息轮询。

页面启动时会**自动建立游客会话**；注册表单直接复用该游客 token，注册成功后自动
continue 进入已登录态。界面上没有“生成游客 token”按钮，也不展示底层 token。

```text
浏览器 ──HTTP 静态资源──▶ web static server (127.0.0.1:3082)
浏览器 ──WebSocket /ws──▶ gateway (127.0.0.1:3081) ──unix socket──▶ kernel
```

## 目录

| 路径              | 作用                                                           |
| ----------------- | -------------------------------------------------------------- |
| `web/server/`     | 静态资源服务器：HTML/CSS/JS、`/api/config`；不代理 gateway     |
| `web/client/`     | 浏览器端：gateway WebSocket 客户端、watch 会话、WeChat 风格 UI |
| `web/public/`     | `index.html` + `style.css`                                     |
| `web/dist/client` | `tsc` 产物，构建后由静态服务器挂到 `/client/*`                 |
| `web/test/`       | 静态服务测试、直连 gateway 的协议测试、客户端 flow 测试        |

## 启动

先按根 README 启动 kernel 并挂载 store，再启动 gateway 和静态服务器：

```sh
npm install
npm run build

# 终端 1：kernel（按根 README 挂 FsStore / AccountStore / GroupStore）
npm run start:kernel

# 终端 2：gateway WebSocket，默认 127.0.0.1:3081/ws
npm run start:gateway

# 终端 3：静态资源，默认 http://127.0.0.1:3082
npm run start:web
```

打开 <http://127.0.0.1:3082>。页面会请求 `GET /api/config`，拿到
`{"gatewayUrl":"ws://127.0.0.1:3081/ws"}` 后直接建 WebSocket，并自动获取
游客 token。登录/注册表单出现即可直接使用，不需要额外点 token 按钮。

开发时用：

```sh
npm run dev:web   # 先构建浏览器端，再用 tsx 直接跑静态服务
```

注意：`npm run dev:web` 不会 watch 浏览器代码；改完 `web/client` 后重跑一次即可。

## 静态服务接口

- `GET /`、`/style.css`、`/client/*`：静态资源。
- `GET /healthz`：`{"ok":true,"static":"xwechat-web"}`。
- `GET /api/config`：`{"gatewayUrl":"ws://127.0.0.1:3081/ws"}`。
- `GET /ws`：404；静态服务不处理 WebSocket，也不会把请求转发给 gateway。
- 其他路径：404。

gateway 地址由静态服务的环境变量决定：

1. `XWECHAT_GATEWAY_URL`（完整 `ws://` / `wss://` URL）优先；
2. 否则用 `XWECHAT_GATEWAY_HOST` + `XWECHAT_GATEWAY_PORT` 拼出
   `ws://<host>:<port>/ws`，默认 `ws://127.0.0.1:3081/ws`。

浏览器端只读 `/api/config`；配置不可用时回退到
`ws://127.0.0.1:3081/ws`。重连时会重新读取配置。

## 安全决策

- **静态服务默认只监听 `127.0.0.1`**（`XWECHAT_WEB_HOST`），不提供 TLS。
- 静态服务不代理 gateway、不处理 upgrade；浏览器 WebSocket 直连 gateway。
- 静态服务响应带 CSP，`connect-src` 只放行 `'self'` 和配置里的 gateway
  origin（例如 `ws://127.0.0.1:3081`），不是宽泛的通配。
- gateway 的 Origin 校验由 gateway 负责：回环地址允许跨端口
  （页面 `127.0.0.1:3082` → gateway `127.0.0.1:3081`）；非回环仍要求同 host。
- token 不写静态服务日志、不写 URL；静态服务没有 token 可转发。
- 浏览器端 token 存在 **`sessionStorage`**（key
  `xwechat.web.credential.v1`），只保存 `{uid, token}`；同一标签页刷新会保留，
  关闭标签页后消失；**不使用 localStorage**。游客 token 只在内存，且不持久化。
  登出、删除账号、continue 失败时清空。
- **客户端/静态服务不 import Store 实现**。浏览器只发 gateway 的路径/动作帧；
  ESLint 对 `web/` 禁止 `@kernel`、`@stores` 等导入。

## 界面与交互

- **登录前**：页面启动自动建立游客会话；只有正常的登录 / 注册标签页，注册成功
  自动 continue 并进入应用。没有 token 按钮或底层 token 展示。
- **宽屏三栏**：左侧会话列表，中间聊天区，右侧群信息面板；群信息可收起。
- **窄屏单栏**：会话列表变成左侧抽屉，群信息变成右侧抽屉，聊天区占满屏幕。
- **会话列表**：群名/UID 搜索、头像、最近消息预览、时间、当前会话未读提示。
- **聊天区**：群名/成员数、消息气泡、Enter 发送、Shift+Enter 换行、新消息提示、
  加载/空态/错误/断线横幅、手动刷新兜底。
- **群信息抽屉**：概览（群名/GXID/群主/转让/退出/解散）、成员、邀请、申请、
  设置（visibility、默认角色、角色表 rank/权限）。
- 创建群、发现群、邀请码加入、申请、个人资料都放在弹窗里；不在聊天区堆
  `open/read/write/close` 按钮。

## 实时消息（watch push）

进入群聊时：

1. 调用 `watch('/group/<gid>/messages', { recursive: false })`；
2. gateway 主动推 `{ kind: 'event', watch: '<fd>', event: { kind: 'created', path, at, seq } }`；
3. `ChatSession` 只处理当前群/当前 watch fd 的事件，读出新 mid 后追加或替换；
4. 切群时先移除监听并 close 旧 fd，再 watch 新群；
5. 断线重连后重新 watch，并重新拉一次最近消息快照；
6. 手动刷新按钮会重试 watch 并拉快照。

**没有 `setInterval`、没有轮询、没有 `readEvent` 循环。** `web/test/client-boundary.test.ts`
会静态检查 `web/client` 中不存在 `setInterval`/`readEvent`；`web/test/chat-session.test.ts`
覆盖“无事件时保持订阅、收到 created 后刷新、切群后旧 fd 不再消费事件”。

## 功能覆盖

账号：自动游客 token、注册（自动 continue）、登录（uid 或 uxid）、继续会话、
登出、读取/修改资料（uxid/nickname/email/password）、删除账号。

群：创建、我的群、discover、群详情、name/gxid、退出/解散、owner 转让。

设置与角色：visibility、memberRole、nonMemberRole、formerOwnerRole；角色列表、
rank、权限节点增删；owner 行在界面上锁定。

成员：列表、角色、改角色、移除、退出、转让群主。

消息：最近消息快照、发送、watch 实时追加/更新、手动刷新兜底；不再做分页或轮询。

邀请：创建、列表、详情、复制、撤销、兑换。

申请：申请、列表、我的状态、通过、拒绝、撤回。

错误会显示在会话内 status、toast 和可展开日志面板中；不会只堆 JSON。

## 环境变量

| 变量                     | 作用                                             |
| ------------------------ | ------------------------------------------------ |
| `XWECHAT_WEB_HOST`       | 静态服务监听地址，默认 `127.0.0.1`               |
| `XWECHAT_WEB_PORT`       | 静态服务端口，默认 `3082`；不要占用 3080         |
| `XWECHAT_GATEWAY_URL`    | 浏览器直连的完整 WebSocket URL；优先于 host/port |
| `XWECHAT_GATEWAY_HOST`   | 拼 `gatewayUrl` 用，默认 `127.0.0.1`             |
| `XWECHAT_GATEWAY_PORT`   | 拼 `gatewayUrl` 用，默认 `3081`                  |
| `XWECHAT_WEB_PUBLIC_DIR` | 静态 HTML/CSS 目录，默认 `<repo>/web/public`     |
| `XWECHAT_WEB_CLIENT_DIR` | 浏览器 JS 目录，默认 `<repo>/web/dist/client`    |

如果 gateway 用 `XWECHAT_GATEWAY_PORT=0` 由系统分配端口，静态服务无法猜出实际
端口，需要额外设置 `XWECHAT_GATEWAY_URL`。

## 脚本

| 脚本                | 作用                                            |
| ------------------- | ----------------------------------------------- |
| `npm run build`     | tsup 全部入口（含 `dist/web.js`）+ 编译浏览器端 |
| `npm run build:web` | 只构建浏览器端和 `dist/web.js`                  |
| `npm run start:web` | 运行静态服务 `dist/web.js`                      |
| `npm run dev:web`   | 构建浏览器端后用 tsx 运行静态服务               |
| `npm run test:web`  | 构建全部入口后跑 `web/test/*.test.ts`           |
| `npm run typecheck` | 根 tsconfig + `web/tsconfig.json`               |
| `npm run lint`      | `eslint src tests web`                          |

## 测试

`npm run test:web` 会启动真实 `dist/kernel.js`（挂三个 store）、`dist/gateway.js`
和静态服务，然后：

1. 校验静态页面、`/api/config`、CSP、`/ws` 404、404 页面，并确认页面不再有
   guest token 控件；
2. 用 Node 原生 WebSocket 按 `/api/config` 直连 gateway，走游客 token、注册、
   continue、非法帧关闭；
3. 校验回环跨端口 Origin 被 gateway 接受、非回环不同 host 被 403；
4. `auth-flow.test.ts` 校验 `XwechatClient.register()` 在未显式取 guest 的情况下
   自动获取游客 token、注册并 continue；
5. `client-flow.test.ts` 覆盖注册、uxid 登录、资料、continue、建群、discover、
   角色 rank/权限、邀请、消息、申请、转让/解散、删号、登出失效，并验证
   `watch` 能收到 gateway 主动推的 created event；
6. `chat-session.test.ts` 校验收到事件后刷新、无事件时保持订阅、切群 close 旧
   watch 后不再消费旧 fd；
7. 静态检查不 import kernel/store、只用 `sessionStorage`、没有轮询/readEvent，
   并校验 `app.ts` 引用的 DOM id 都存在于 `index.html`。

## 已知限制 / 风险

- 静态服务和 gateway 之间不再有代理，但 gateway 到客户端仍是无 TLS 的
  WebSocket，只适合本机开发；上生产需要 TLS/WSS 或受控反向代理。
- 只有当前打开的群有 watch；没有进入的群不会在后台订阅，因此会话列表的未读
  只在当前会话滚动离开底部/页面不可见时累计；离开群后没有全局未读推送。
- 最近消息快照是“readdir 全部 mid + 逐条 read”，仍带 N+1；只保留最近 50 条，
  没有“加载更早”分页。量大时应在协议侧增加批量/反向分页能力。
- 群列表预览会为最多 20 个群各做一次快照读取；群很多时首屏仍有额外开销。
- 没有登录限流；静态服务只服务回环地址，gateway 有 Origin 校验，但仍不建议
  暴露到公网。
- `sessionStorage` 按标签页隔离；关闭标签页后需要重新登录（CLI token 文件不受影响）。
- 群设置/角色/申请按钮是否显示没有完全按权限预判，最终由 store 返回
  `permission denied` 并在界面展示。
- 没有真实浏览器 E2E；当前测试是 Node WebSocket、静态服务、ChatSession 单元和
  DOM id 静态检查。
