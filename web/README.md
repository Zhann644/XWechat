# xwechat web 客户端

浏览器可用的 Web 客户端。它不直接连 gateway 的 TCP/NDJSON，而是连本地 Node
桥接层；桥接层再为每条 WebSocket 建立一条 gateway TCP 连接。

```text
浏览器 ──HTTP 静态资源──▶ web bridge ──TCP NDJSON──▶ gateway ──unix socket──▶ kernel
浏览器 ──WebSocket JSON──▶ web bridge
```

## 目录

| 路径              | 作用                                                    |
| ----------------- | ------------------------------------------------------- |
| `web/server/`     | 桥接层：HTTP 静态文件、WebSocket 握手/帧、gateway 转发  |
| `web/client/`     | 浏览器端：gateway 协议客户端、账号/群/消息/邀请/申请 UI |
| `web/public/`     | `index.html` + `style.css`                              |
| `web/dist/client` | `tsc` 产物，构建后由桥接层挂到 `/client/*`              |
| `web/test/`       | 桥接协议测试、真实 kernel/gateway 下的客户端 flow 测试  |

## 启动

先按根 README 启动 kernel 并挂载 store，再启动 gateway：

```sh
npm install
npm run build

# 终端 1：kernel（按根 README 挂 FsStore / AccountStore / GroupStore）
npm run start:kernel

# 终端 2
npm run start:gateway

# 终端 3
npm run start:web
# web bridge listening on http://127.0.0.1:3082
```

打开 <http://127.0.0.1:3082>。开发时用：

```sh
npm run dev:web   # 先构建浏览器端，再用 tsx 直接跑桥接层
```

注意：`npm run dev:web` 不会 watch 浏览器代码；改完 `web/client` 后重跑一次即可。

## 桥接层协议

- `GET /`、`/style.css`、`/client/*`：静态资源。
- `GET /healthz`：`{"ok":true,"bridge":"xwechat-web"}`。
- `GET /ws` 升级为 WebSocket。双向消息就是 gateway 的 JSON 帧：

```json
{"kind":"call","id":"c1","credential":{"uid":"","token":"..."},"request":{"name":"open","args":[...]}}
```

```json
{"kind":"return","id":"c1","result":{"ok":true,"value":{"ok":true,"value":...}}}
```

桥接层只校验 `kind`、`id`、`request`、`credential` 的形状，不解释 request；
`credential` 只透传，不写日志。每条 WebSocket 对应一条新的 gateway TCP 连接，
所以 gateway 的游客 token 捕获、continue 捕获、断连 logout 语义保持不变。

## 安全决策

- **默认只监听 `127.0.0.1`**（`XWECHAT_WEB_HOST`），不提供 TLS。
- 浏览器 WebSocket 必须带同源 `Origin`；非回环或不同端口的 Origin 在握手阶段
  返回 403。非浏览器客户端没有 `Origin` 时按本机工具放行。
- 单帧上限 4 MiB；非法帧关闭连接。
- token 不写日志、不写 URL；桥接层日志只有连接编号、错误和关闭事件。
- 静态文件拒绝目录穿越；响应带 CSP、`nosniff`、`DENY`、`no-referrer`。
- 浏览器端 token 存在 **`sessionStorage`**（key
  `xwechat.web.credential.v1`），只保存 `{uid, token}`；同一标签页刷新会保留，
  关闭标签页后消失；**不使用 localStorage**。游客 token 只在内存，且不持久化。
  登出、删除账号、continue 失败时清空。
- **客户端/桥接层不 import Store 实现**。浏览器只发 gateway 的路径/动作帧；
  ESLint 对 `web/` 禁止 `@kernel`、`@stores` 等导入。

## 功能覆盖

账号：游客 token、注册、登录（uid 或 uxid）、继续会话、登出、读取/修改资料
（uxid/nickname/email/password）、账号列表、删除账号。

群：创建、我的群、discover、群详情、name/gxid、退出/解散、owner 转让。

设置与角色：visibility、memberRole、nonMemberRole、formerOwnerRole；角色列表、
rank、权限节点增删；owner 行在界面上锁定。

成员：列表、角色、改角色、移除、退出、转让群主。

消息：发送、分页列表、逐条读取 body/sender/createdAt。

邀请：创建、列表、详情、撤销、兑换。

申请：申请、列表、我的状态、通过、拒绝、撤回。

所有错误都会显示在页面底部的“操作 / 错误”面板，并弹出 toast；不会只堆 JSON。

## 环境变量

| 变量                     | 作用                                          |
| ------------------------ | --------------------------------------------- |
| `XWECHAT_WEB_HOST`       | 桥接层监听地址，默认 `127.0.0.1`              |
| `XWECHAT_WEB_PORT`       | 桥接层端口，默认 `3082`；`0` 表示系统分配     |
| `XWECHAT_GATEWAY_HOST`   | gateway 地址，默认 `127.0.0.1`                |
| `XWECHAT_GATEWAY_PORT`   | gateway 端口，默认 `3081`                     |
| `XWECHAT_WEB_PUBLIC_DIR` | 静态 HTML/CSS 目录，默认 `<repo>/web/public`  |
| `XWECHAT_WEB_CLIENT_DIR` | 浏览器 JS 目录，默认 `<repo>/web/dist/client` |

## 脚本

| 脚本                | 作用                                            |
| ------------------- | ----------------------------------------------- |
| `npm run build`     | tsup 全部入口（含 `dist/web.js`）+ 编译浏览器端 |
| `npm run build:web` | 只构建浏览器端和 `dist/web.js`                  |
| `npm run start:web` | 运行 `dist/web.js`                              |
| `npm run dev:web`   | 构建浏览器端后用 tsx 运行桥接层                 |
| `npm run test:web`  | 构建 web 后跑 `web/test/*.test.ts`              |
| `npm run typecheck` | 根 tsconfig + `web/tsconfig.json`               |
| `npm run lint`      | `eslint src tests web`                          |

## 测试

`npm run test:web` 会启动真实 `dist/kernel.js`（挂三个 store）和 `dist/gateway.js`，
然后：

1. 校验静态资源、健康检查、404；
2. 用原生 WebSocket 走 bridge 拿游客 token、读 token、注册、关闭 fd；
3. 校验非法帧被关闭、跨站 Origin 被 403、token 不出现在 bridge 日志；
4. 用浏览器端 `XwechatClient` 覆盖注册、uxid 登录、资料、continue、建群、
   public discover、创建角色/rank/权限、邀请兑换、消息发送/读取、退出、
   申请/审批、转让/解散、删除账号、登出后旧 token 失效；
5. 静态检查 `web/client`/`web/server` 不 import kernel/store，浏览器只用
   `sessionStorage`，并校验 `app.ts` 引用的 DOM id 都存在于 `index.html`。

## 已知限制 / 风险

- 桥接层和 gateway 之间仍是明文 TCP，只适合本机开发；上生产需要 TLS/WSS
  或把桥接层放到受控反向代理后面。
- 浏览器端没有实时推送：消息/申请需要手动刷新或切 tab 时重新拉取。
- 消息页是 N+1 读取（先 readdir 再逐条 read），本地数据量下可接受；量大时
  应该在 gateway 侧增加批量接口。
- 账号列表会列出所有 uid，这是 AccountStore 现有语义；生产环境需要收敛权限。
- 没有登录限流、没有 CSRF token；桥接层只服务回环地址，且 WebSocket 有 Origin
  校验，但仍不建议暴露到公网。
- `sessionStorage` 按标签页隔离；关闭标签页后需要重新登录（CLI token 文件不受影响）。
- 群设置/角色/申请按钮是否显示没有完全按权限预判，最终由 store 返回
  `permission denied` 并在界面展示。
