# Web 前端待办与差距

> 范围：只读盘点 `web/`、`web/README.md`、根 README 的 Web 部分，以及
> `web/test/` 下的 Web 测试。
>
> 本文只记录 **Web 前端 / 静态服务** 范围。kernel、store、gateway 的后端待办
> 由主会话写在 `docs/backend-todo.md`；TLS/WSS 属于前后端部署边界，唯一放在
> 本文 P0-1，后端文档不重复。
>
> 盘点结论：共 **27 条**待办/差距 —— P0 **2** 条、P1 **12** 条、P2 **13** 条。
> 另有“已做”与“不打算做”单独列出，避免把已完成能力误当成待办。

## 结论速览

### 已做（本次只确认，不作为待办）

- 浏览器直接连 gateway WebSocket，静态服务只提供页面和 `/api/config`：
  `web/client/gateway.ts:32-51`、`web/client/app.ts:261-298`、测试
  `浏览器/Node WebSocket 直连 gateway，静态服务只提供配置`。
- 静态服务没有 `/ws` 代理：`web/server/static-server.ts:108-122`，测试
  `静态服务：页面、配置、CSP 与 /ws 不代理`。
- CSP 只放行自身和 gateway origin，带 `nosniff` / `DENY` / `no-referrer`：
  `web/server/static.ts:52-72`、`web/server/static-server.ts:167-177`。
- 回环地址跨端口 Origin 由 gateway 接受，非回环不同 host 被 403：
  `web/test/gateway-ws.test.ts` 的 `浏览器/Node WebSocket 直连 gateway，静态服务只提供配置`。
- token 登录态存 `sessionStorage`，游客 token 只在内存：
  `web/client/app.ts:226-257`、`web/public/index.html:38-50`、测试
  `浏览器 token 只使用 sessionStorage，不使用 localStorage`。
- 有连接代次保护和指数退避重连：`web/client/app.ts:261-312`。
- 有统一错误日志 / toast / 分区 status：`web/client/app.ts:88-155`。
- 核心账号、群、角色、成员、消息、邀请、申请流程有客户端 flow 测试：
  `web/test/client-flow.test.ts` 的 `web client flow：账号、群、角色、邀请、消息、申请与删除`。
- 客户端/静态服务不 import kernel/store：`web/test/client-boundary.test.ts`。
- 静态文件有目录穿越防护：`web/server/static.ts:126-144`。
- gateway 调用有 15 秒超时：`web/client/gateway.ts:31`、`web/client/gateway.ts:155-159`。
- 基础响应式断点存在：`web/public/style.css:801-839`（但没有真实浏览器/移动端验证，见 P2-4）。

### 未做

- P0：2 条（TLS/WSS、跨群异步竞态）。
- P1：12 条（实时性、N+1、搜索/分页、权限预判、账号列表隐私、防重复提交、
  token 暴露面、会话续期、配置回退、错误重试）。
- P2：13 条（loading、表单校验、可访问性、移动端、UID 展示、邀请/消息细节、
  静态缓存、静态测试、重连加固、多标签同步、浏览器 E2E、Origin 配置诊断）。

### 不打算做（当前 Web/协议边界内）

- 不恢复 bridge / TCP 代理；静态服务继续只提供资源。
- 不在静态服务里内置 TLS/反向代理；TLS 终止交给部署层（反向代理、网关或
  本地 TLS 代理），浏览器用 `wss://`。
- 不把 token 长期放 `localStorage`；继续 `sessionStorage` + 内存游客 token。
- 不单独实现当前 gateway 协议没有的消息编辑/撤回、角色删除、实时 push 协议；
  这些需要协议/后端先支持。
- 不在 Web 侧做登录限流、账号权限模型等服务端能力；Web 只展示服务端错误。
- 不做离线/PWA/service worker；当前登录态和消息依赖实时 gateway。

## P0 正确性 / 安全

### P0-1 直连 WebSocket 没有 TLS/WSS，非回环部署会明文传输 token

- **状态**：未做（已知部署限制）。
- **问题**：浏览器通过 `ws://` 直连 gateway；静态服务也没有 TLS。只有默认的
  回环地址让风险受控，一旦 `XWECHAT_GATEWAY_URL` 指向非回环主机，token 和消息
  都在明文 WebSocket 上传输。
- **影响**：网络窃听可拿到 session token，进而冒充账号；也违反生产环境的基本
  传输安全要求。
- **证据**：`web/README.md:147-148`、根 `README.md:295`；
  `web/server/main.ts:91-94` 只提示非回环监听，不提供 TLS；
  `web/client/gateway.ts:32` 默认 `ws://127.0.0.1:3081/ws`。
- **建议动作**：保持默认回环；在 `main.ts` 检测非回环 gateway URL 时输出明确
  警告；生产部署在 gateway 前做 TLS 终止并配置
  `XWECHAT_GATEWAY_URL=wss://...`。不要在静态服务里实现 TLS（见“不打算做”）。

### P0-2 快速切群/切 tab 时没有请求代次保护，旧响应可能覆盖新群数据

- **状态**：未做。
- **问题**：`selectGroup()` 设置 `selectedGid` 后直接 `await` 多个读取；各
  `loadGroupOverview` / `loadMessagesTab` / `loadMembersTab` 等没有在 await
  之后检查当前选中的群或 tab。用户快速从群 A 切到群 B 时，A 的慢响应可以
  写进 B 的详情、成员或消息区域。
- **影响**：轻则显示错群数据，重则把 A 群的成员/消息展示在 B 群标题下，造成
  数据归属误判。连接代码已经有 `generation` 保护（`web/client/app.ts:26`、
  `web/client/app.ts:276`），但数据加载没有复用这个模式。
- **证据**：`web/client/app.ts:605-618`（`selectGroup`）、
  `web/client/app.ts:628-663`（overview 直接写 DOM）、
  `web/client/app.ts:920-942`（members）、
  `web/client/app.ts:1043-1091`（messages）、
  `web/client/app.ts:667-677`（tab 切换）。
- **建议动作**：为每次加载捕获 `requestGid`/`requestTab`/递增 token，在所有
  await 后检查 `selectedGid === requestGid && activeTab === requestTab` 再写
  DOM；消息还要校验 offset 和当前群。

## P1 功能缺口

### P1-1 没有实时推送，消息/申请只能手动刷新或切 tab

- **状态**：未做。
- **问题**：页面没有轮询、SSE、WebSocket 服务端推送或 visibility 刷新；消息、
  申请、成员、邀请都只在加载 tab 或点击刷新按钮时更新。
- **影响**：聊天和审批体验落后；新消息/新申请不会自动出现，用户容易错过。
- **证据**：`web/README.md:149`；`web/client/app.ts:1449-1471` 只有手动刷新
  按钮；`web/client/app.ts` 中没有 `setInterval`/`visibilitychange`（全局搜索
  为空）。
- **建议动作**：先做可见标签页的轻量轮询（消息、申请；带退避、失焦暂停），
  或增加“有新消息”提示；真正的服务端 push 需要协议支持，不在本清单展开。

### P1-2 消息读取是 N+1：每页先 readdir，再逐条读 body/sender/createdAt

- **状态**：未做（性能缺口）。
- **问题**：`loadMessagesTab()` 先 `listMessages()`，再对每个 mid 调
  `readMessage()`；后者分别读 body、sender、createdAt，三个读请求。
  默认 20 条消息一页时约 1 + 20 × 3 = 61 次 gateway 调用，而且串行。
- **影响**：群消息多、网络/存储慢时页面明显卡顿；切换 tab 会重复整页读取。
- **证据**：`web/client/app.ts:1043-1091`（循环读）、
  `web/client/gateway.ts:762-787`（单条消息 3 次读）、
  `web/client/gateway.ts:749-760`（readdir 分页）。
- **建议动作**：前端控制页大小，列表先只显示 mid/sender/时间，点击后再取 body；
  或缓存已读消息。若要在一次请求内批量取，需要协议提供批量读，不在 Web 侧
  单独实现。

### P1-3 群名、成员角色、角色权限、邀请详情、申请状态都是 N+1 读取

- **状态**：未做（性能缺口）。
- **问题**：群列表逐个 `readGroupField(gid, 'name')`；成员列表逐个读角色；
  角色表逐个读 rank 和 permissions；邀请列表逐个读 createdBy/expiresAt；
  申请列表逐个读状态。列表越大，串行网关调用越多。
- **影响**：大群/多群时首屏慢；每次刷新都重新付出同样成本。
- **证据**：`web/client/app.ts:586-589`（群名）、
  `web/client/gateway.ts:693-724`（成员角色）、
  `web/client/gateway.ts:606-644`（角色 rank/权限）、
  `web/client/app.ts:1149-1162` + `web/client/gateway.ts:804-826`（邀请详情）、
  `web/client/gateway.ts:855-878`（申请状态）。
- **建议动作**：列表先渲染 UID/名称占位，详情按需加载；限制首屏数量并缓存；
  可用 `Promise.all` 并发但不改变 N+1 本质，需注意 gateway 连接顺序和限流。

### P1-4 没有搜索/筛选：群、成员、邀请、申请都只能全量浏览

- **状态**：未做。
- **问题**：页面没有搜索框或筛选控件；群列表只分“我的群 / Discover”，成员/
  邀请/申请直接全量渲染，消息也没有搜索。
- **影响**：群多、成员多时难以定位目标；只能靠滚动和肉眼查找。
- **证据**：`web/public/index.html:135-158`（群列表只有静态表单）、
  `web/public/index.html:189-202`（tab 列表）、
  `web/client/app.ts:568-603`（群列表无过滤）、
  `web/client/app.ts:1134-1184`（邀请）、`web/client/app.ts:1241-1267`（申请）。
- **建议动作**：先做客户端过滤（已加载列表按 UID/名称/状态），再做消息内容
  搜索；服务端搜索/查询接口不属于当前 Web 范围。

### P1-5 除消息外没有分页/懒加载

- **状态**：未做。
- **问题**：成员、角色、邀请、申请、群列表全部用默认 `READDIR_ALL` 一次性
  读取；只有消息页有 offset/limit 输入和上一页/下一页。
- **影响**：大群或大量申请时首屏慢、DOM 节点多、滚动卡。
- **证据**：`web/client/gateway.ts:1020`（`readDirPath` 默认 `READDIR_ALL`）、
  `web/client/gateway.ts:693-724`、`web/client/gateway.ts:798-802`、
  `web/client/gateway.ts:855-878`；消息分页在
  `web/client/app.ts:1047-1053`、`web/client/app.ts:1119-1130`。
- **建议动作**：为列表加 offset/limit 或“加载更多”；优先成员、邀请、申请。
  先限制渲染数量，再做真正的分页。

### P1-6 权限按钮没有预判，用户会点到必然失败的写操作

- **状态**：未做（服务端仍会正确拒绝）。
- **问题**：角色卡的 rank/权限编辑、成员卡的“设置角色/转让群主/移除”、
  申请卡的“通过/拒绝”都按“有数据”渲染，没有根据当前用户角色、角色 rank、
  角色 permissions 或 owner 身份做前端预判。
- **影响**：普通成员/访客能看到并点击无权操作，只会在提交后收到
  `permission denied`；增加误操作和“页面坏了”的错觉。
- **证据**：`web/client/app.ts:753-859`（角色操作全部展示）、
  `web/client/app.ts:996-1034`（成员操作）、
  `web/client/app.ts:1296-1304`（审批按钮）、`web/README.md:156`。
- **建议动作**：从 `readSettings()` 的角色表和当前成员角色计算
  `can(permission)` + rank 比较，禁用/隐藏不可用按钮并给出 tooltip；保留
  服务端错误作为兜底。

### P1-7 “账号列表”把所有账号 uid 暴露给任意已登录用户

- **状态**：未做（隐私/权限展示缺口）。
- **问题**：登录后点击“账号列表”会调用 `readdir /account` 并渲染所有 uid；
  页面没有额外确认、脱敏或权限说明。
- **影响**：任意登录用户可枚举账号 uid，为撞库/骚扰/信息收集提供便利；这与
  “最小暴露”不一致。
- **证据**：`web/public/index.html:118-122`、`web/client/app.ts:530-541`、
  `web/README.md:152`（已承认 AccountStore 现有语义）。
- **建议动作**：Web 端先隐藏/移除该入口，或加明确提示与二次确认；是否允许
  枚举应由账号权限模型决定（不在本文展开后端改动）。

### P1-8 写操作没有统一的进行中状态，按钮可重复提交

- **状态**：未做。
- **问题**：`onSubmit`/`onClick` 只负责阻止默认行为并触发 async 函数，没有
  在请求开始后禁用按钮或表单；发送消息、创建邀请、审批、删除等都可连点。
- **影响**：重复发送消息/邀请、重复审批或重复删除；非幂等写操作会制造脏数据。
- **证据**：`web/client/app.ts:102-114`（绑定无 busy 控制）、
  `web/client/app.ts:1432-1507`（全部绑定）、
  `web/public/style.css:272` 虽有 `button:disabled` 样式，但 app.ts 没有设置
  `disabled`（全局搜索无 `disabled` 赋值）。
- **建议动作**：为每个表单/操作维护 busy 标志，请求期间禁用提交按钮并显示
  loading；失败后再恢复；消息发送可按 mid 去重。

### P1-9 token 存在 sessionStorage，游客 token 直接显示在 DOM，XSS 可窃取

- **状态**：部分完成（存储位置已明确，暴露面硬化未做）。
- **问题**：登录 token 是 `sessionStorage` 里的明文 JSON；游客 token 直接写进
  `#guest-token-value`。虽然没有 `innerHTML`，CSP 也限制了脚本源，但同源脚本
  或未来引入的第三方脚本仍可读取 token。
- **影响**：一旦出现 XSS，token 可被直接读出并冒用；游客 token 还会在屏幕上
  暴露给旁观者/录屏。
- **证据**：`web/client/app.ts:226-257`（sessionStorage）、
  `web/public/index.html:38-50`（游客 token DOM）、
  `web/client/app.ts:403-421`（写入 token）、
  `web/server/static.ts:52-72`（CSP）；当前未发现 `innerHTML`/`eval` 等 sink。
- **建议动作**：保持 `textContent` 和严格 CSP；提供“只放内存”的会话选项；
  游客 token 默认遮罩并提供显式显示/复制；在 `pagehide` 时清理内存 credential。
  不要把 token 改存 localStorage。

### P1-10 会话只在连接/手动按钮时继续，长时间打开页面不会主动续期

- **状态**：未做。
- **问题**：`restoreSession()` 只在连接时续期；`handleContinue()` 需要用户手动
  点“继续会话”。没有定时续期、过期倒计时或收到权限错误后的自动 continue。
- **影响**：长时间挂机后 token 过期，用户下一次操作才发现失败；游客 token
  10 分钟内不操作也会过期（`web/client/app.ts:420` 有提示，但没有定时处理）。
- **证据**：`web/client/app.ts:314-336`（连接时 continue）、
  `web/client/app.ts:459-475`（手动 continue）。
- **建议动作**：在活跃页面定时 `continueSession()`（例如每 12 小时或按 TTL
  半衰期），或在首次 `permission denied` 时尝试续期并重试一次；用状态栏提示。

### P1-11 `/api/config` 失败时静默回退到本机默认 gateway

- **状态**：未做（可观测性缺口）。
- **问题**：`resolveGatewayUrl()` 无论 `/api/config` 返回 4xx/5xx、JSON 非法
  还是网络失败，都直接回退 `ws://127.0.0.1:3081/ws`，页面不提示当前使用的是
  配置值还是回退值。
- **影响**：静态服务配置了非默认 gateway 时，失败会悄悄连到错误地址，表现为
  “页面能开但登录/数据全错”，排查困难。
- **证据**：`web/client/gateway.ts:32-51`（回退逻辑）、
  `web/server/static-server.ts:108-116`（配置接口）。
- **建议动作**：记录/显示 gateway URL 和来源（config/fallback）；配置接口
  返回非 2xx 或格式错误时在 UI 显示黄色警告；必要时提供“重试配置”按钮。

### P1-12 错误展示不统一，部分区块没有重试入口

- **状态**：部分完成。
- **问题**：`fail()` 会 log + toast，但 settings/roles/members/messages/invites/
  applications 的加载失败大多只写分区 `status`，没有统一的“重试”按钮；
  原始 `permission denied` 等错误直接展示给用户。
- **影响**：用户可能只看到一行 status，不知道下一步；错误分散在 toast、
  日志和分区文本，定位成本高。
- **证据**：`web/client/app.ts:142-145`（统一 fail）、
  `web/client/app.ts:720-722`、`web/client/app.ts:932-934`、
  `web/client/app.ts:1056-1058`、`web/client/app.ts:1245-1252`（只 setStatus）。
- **建议动作**：每个 tab 的 status 旁加重试按钮；把常见 error 映射为中文可执行
  提示；保留原始错误到日志；失败时滚动/聚焦到对应区块。

## P2 体验 / 工程

### P2-1 缺少 loading/骨架屏，操作反馈只有文字 status/toast

- **状态**：未做。
- **问题**：请求进行中没有 spinner、骨架屏或按钮禁用；页面只靠 status 文本和
  toast 表达进度。
- **影响**：慢请求时用户不知道是否生效，容易重复点击（与 P1-8 相关）。
- **证据**：`web/client/app.ts:88-114`（setStatus/bind）、
  `web/public/style.css:272`（有 disabled 样式但未使用）。
- **建议动作**：统一 `setBusy()`，按钮 loading、列表 skeleton、tab 加载状态；
  完成/失败后恢复焦点。

### P2-2 表单校验主要依赖服务端，UXID/GXID 等没有前端长度校验

- **状态**：未做。
- **问题**：登录/注册/资料/群 GXID 等表单只做必填和少量 type 校验；UXID/GXID
  没有 `minlength`/`pattern`，登录密码无确认/强度提示，修改密码无二次确认。
- **影响**：用户提交后才看到服务端 `invalid argument`；错误落到 toast，字段
  旁边没有定位。
- **证据**：`web/public/index.html:52-115`（账号表单）、
  `web/public/index.html:209-219`（GXID 只有 placeholder）、
  `web/public/index.html:281-288`（rank 有 min/max）。
- **建议动作**：按协议规则加 `minlength`/pattern/二次确认，做字段级错误展示；
  服务端仍是最终校验。

### P2-3 可访问性：tab 只有 `role="tablist"`，没有 `aria-selected`/`aria-controls`/焦点管理

- **状态**：部分完成（有语义容器的雏形）。
- **问题**：七个 tab 按钮没有 `role="tab"`、`aria-selected`、`aria-controls`，
  panel 没有 `role="tabpanel"`/`aria-labelledby`；`activateTab()` 只切 class，
  不移动焦点，也不处理方向键。日志有 `aria-live`、toast 有 `role="status"`。
- **影响**：屏幕阅读器和键盘用户难以知道当前 tab 和面板关系。
- **证据**：`web/public/index.html:189-202`、`web/public/index.html:391-400`、
  `web/client/app.ts:667-677`。
- **建议动作**：补齐 ARIA 关系与 roving tabindex，支持左右方向键/Home/End；
  切换后聚焦 panel 标题；给动态错误加 `aria-live`。

### P2-4 移动端只有 CSS 断点，没有真实设备和浏览器验证

- **状态**：部分完成。
- **问题**：样式有 980px/620px 断点，窄屏会把双列变单列、日志面板改为静态；
  但没有触摸目标、横向溢出、软键盘、窄屏消息/角色卡的真实验证。
- **影响**：手机/小平板上可能出现按钮拥挤、日志遮挡、输入框被键盘遮挡等问题。
- **证据**：`web/public/style.css:801-839`；Web 测试全是 Node/ws/fetch，没有
  浏览器 viewport 测试。
- **建议动作**：至少做 360/390/768 宽度的真实浏览器走查；补移动端 E2E（见
  P2-12）；检查最小触摸目标 44px。

### P2-5 成员、消息发送者只显示 UID，没有昵称/资料辅助

- **状态**：未做。
- **问题**：成员卡显示 `uid/role`，消息 meta 显示 sender uid；没有读取账号
  nickname/uxid 的展示层辅助。
- **影响**：纯 UID 列表可读性差，用户难以对应真实账号。
- **证据**：`web/client/app.ts:960-963`（成员）、
  `web/client/app.ts:1077-1081`（消息 sender）。
- **建议动作**：在成本允许时并行/懒加载昵称并缓存；至少给 UID 加复制按钮和
  “查看资料”入口；注意不要因此扩大 N+1。

### P2-6 邀请码没有复制按钮/倒计时，只有文本和格式化过期时间

- **状态**：未做。
- **问题**：创建邀请后 toast 显示 code，列表展示 code 和 `createdBy/expiresAt`；
  没有一键复制、过期倒计时或“即将过期”提示。
- **影响**：邀请码易抄错；用户需要自己计算 24 小时有效期。
- **证据**：`web/client/app.ts:1186-1194`（创建后 toast）、
  `web/client/app.ts:1149-1177`（列表详情）、
  `web/client/app.ts:1093-1101`（时间格式化）。
- **建议动作**：加复制按钮（Clipboard API）、相对过期时间/过期态；过期后自动
  从列表移除或标灰。

### P2-7 消息展示缺少日期分组、自动滚动、搜索；编辑/撤回不做

- **状态**：未做/不打算做（编辑、撤回）。
- **问题**：消息卡按当前页顺序直接渲染，没有按日期分组、没有滚动到最新、没有
  内容搜索；协议也没有消息编辑/撤回节点，前端不单独提供这些按钮。
- **影响**：长会话浏览效率低；发送后不一定能看到最新消息（尤其 offset 非 0）。
- **证据**：`web/client/app.ts:1075-1084`（消息卡）、
  `web/client/app.ts:1103-1117`（发送后只重新加载当前页）。
- **建议动作**：发送后跳到最新页/滚到底；按日期分组；对已加载页做客户端搜索。
  编辑/撤回等协议支持前不展示按钮。

### P2-8 静态服务对所有资源 `no-store`，且没有压缩/ETag

- **状态**：未做（性能优化）。
- **问题**：`setSecurityHeaders()` 统一设置 `Cache-Control: no-store`，JS/CSS
  每次刷新都重新下载；没有 gzip/br、ETag/Last-Modified。
- **影响**：本地影响小，但远程/慢网络下重复加载成本高；也不利于后续部署。
- **证据**：`web/server/static.ts:72`；没有压缩相关代码。
- **建议动作**：开发环境保持 no-store；生产构建给静态资源加 hash 和长缓存，
  或者按环境配置 cache；压缩可交给反向代理，避免引入依赖。

### P2-9 静态服务测试只覆盖 happy path，缺少 HEAD/405/路径穿越/配置异常

- **状态**：未做（测试缺口）。
- **问题**：`static-server.test.ts` 覆盖了首页、config、CSP、404 和 `/ws` 404；
  没有 HEAD、非 GET/HEAD 的 405、编码后的 `..`、错误 gatewayUrl、空/重复
  config、静态目录缺失等边界。
- **影响**：安全/健壮性回归不一定被 CI 捕获。
- **证据**：`web/test/static-server.test.ts`（测试名
  `静态服务：页面、配置、CSP 与 /ws 不代理`）、
  `web/server/static.ts:79-144`（HEAD/路径处理）。
- **建议动作**：补 HEAD 与 405、`%2e%2e`/双重编码、非法 gatewayUrl 回退、
  缺失 publicDir/clientDir 的测试。

### P2-10 重连策略没有 jitter、online/visibility 感知、心跳

- **状态**：部分完成。
- **问题**：重连是固定 500ms × 2^attempt，最多 6 次后要求手动；没有随机抖动、
  没有监听 `online`/`visibilitychange`，也没有应用层 ping/pong 来判断半开连接。
- **影响**：多标签同时断线会同步重连；休眠唤醒/网络切换后可能长时间停在
  “连接失败”，只能手动点重连。
- **证据**：`web/client/app.ts:300-312`；`web/client/gateway.ts:79-127` 只做
  连接和 5 秒超时，没有心跳。
- **建议动作**：加 jitter、监听 `online`/`visibilitychange` 自动重试、把连接
  状态暴露到 UI；心跳可在应用层做轻量 `call` 或依赖后续 gateway 协议。

### P2-11 `sessionStorage` 按标签页隔离，多标签登录/登出不同步

- **状态**：未做（已知限制）。
- **问题**：登录态只存在当前标签页；另一个标签页登录/登出不会同步，也没有
  `storage` 事件或 BroadcastChannel。
- **影响**：多标签时出现“一个标签已登录、另一个仍未登录”的困惑；cookie/本地
  存储策略不同导致的预期差异。
- **证据**：`web/README.md:76`、`web/README.md:155`、
  `web/client/app.ts:226-257`；全局搜索无 `storage` 事件。
- **建议动作**：监听 `storage`/BroadcastChannel 同步 credential 和登出；
  若希望跨标签持久登录，再单独评估安全策略（不要直接改 localStorage）。

### P2-12 没有真实浏览器 E2E，只有 Node/WebSocket/静态断言

- **状态**：未做（测试工程缺口）。
- **问题**：Web 测试覆盖直连协议、静态服务、DOM id 一致性和高层 client flow，
  但没有任何按钮点击、表单提交、tab 切换、重连、sessionStorage 失败的浏览器级
  测试。
- **影响**：UI 渲染/事件绑定/移动端布局回归可能只靠人工发现；P0-2 这类竞态也
  难以用现有测试捕获。
- **证据**：`web/test/` 只有 `node:test` 文件；测试名见
  `web/test/static-server.test.ts`、`web/test/gateway-ws.test.ts`、
  `web/test/client-flow.test.ts`、`web/test/client-boundary.test.ts`。
- **建议动作**：引入最小 Playwright/Chromium 场景（登录、建群、消息、切 tab、
  断线重连、窄屏）；若要避免大依赖，至少加浏览器手动回归清单。

### P2-13 gateway 与页面 Origin 不匹配时没有前端诊断

- **状态**：未做（运维/体验）。
- **问题**：静态服务按 `XWECHAT_GATEWAY_URL`/host 生成配置；如果页面是非回环
  host、gateway URL 又是另一个 host，gateway 会按 Origin 规则拒绝，但前端只
  表现为“连接失败”，不会指出是 Origin/host 不匹配。
- **影响**：部署时容易误判为 gateway 没启动；排查需要看浏览器控制台和 gateway
  日志。
- **证据**：`web/server/main.ts:54-73`（配置生成）、
  `web/server/static-server.ts:108-116`（下发配置）、
  `web/test/gateway-ws.test.ts`（回环跨端口 101、非回环 403）。
- **建议动作**：前端比较 `location.host` 与配置 host，非回环且不一致时展示
  明确提示；或由静态服务启动时校验并输出警告。

## 测试现状（与缺口对照）

| 测试文件 / 名称                                                                            | 已覆盖                                                                   | 未覆盖                                 |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------- |
| `web/test/static-server.test.ts` / `静态服务：页面、配置、CSP 与 /ws 不代理`               | 静态页面、`/api/config`、CSP、`/ws` 404、404                             | HEAD/405、路径穿越、配置异常、缺失目录 |
| `web/test/gateway-ws.test.ts` / `浏览器/Node WebSocket 直连 gateway，静态服务只提供配置`   | 配置直连、游客 token、注册、continue、非法帧、回环跨端口 101、非回环 403 | 真实浏览器 Origin 行为、重连、心跳     |
| `web/test/client-flow.test.ts` / `web client flow：账号、群、角色、邀请、消息、申请与删除` | 账号/资料/登录/continue、群、角色、邀请、消息、申请、转让/解散、删号     | UI 事件、权限预判、分页/搜索、竞态     |
| `web/test/client-boundary.test.ts` / 三条边界测试                                          | 禁止 store import、sessionStorage、DOM id 一致性                         | 运行时 XSS/ARIA/移动端/加载态          |

## 附：本次未改动的范围

本次只读盘点，没有修改 `web/`、`README.md`、根配置或测试，也没有 commit。
`src/gateway/`、`src/client/` 与 `docs/backend-todo.md` 不在本次改动范围内。
