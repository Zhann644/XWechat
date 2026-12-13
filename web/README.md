# XWechat Web

`web/` 是从零重写的 TypeScript Web 客户端。当前包含两层内容：

1. 一个不依赖前端框架的最小声明式元件层（`Component` / `Column` / `Row` / `Text` / `Button` / `IconButton` / `Input` / `TextArea` / `Signal`）。
2. 基于这套元件搭出的 XWechat 界面壳：深色主题、窄导航、会话栏、聊天区、登录/游客状态、连接状态条、群信息大弹窗、账号/设置弹窗和窄屏抽屉。

当前不连接 Gateway，也没有任何 WebSocket / Store RPC 调用：数据全部由 [`MockChatGateway`](src/app/gateway/mock-chat-gateway.ts) 在内存中驱动 UI，Mock 的接口形状不代表后端最终契约。UI 只依赖 [`ChatStore`](src/app/store.ts)、[`UiStore`](src/app/store/ui-store.ts)、[`SettingsStore`](src/app/store/settings-store.ts) 和领域类型。真实 Gateway 只需替换 gateway 适配层，不改元件和组件。

旧 Web 客户端没有恢复。所有改动都在 `web/` 内，不依赖也不修改根项目的 `src/`。

## 当前界面

```text
┌────┬──────────────────────┬───────────────────────────────┐
│ 群 │ [search 搜索会话] ⊕  │ [XW] XWechat 设计群  6 位成员 │
│ 通 │ ┌──────────────────┐ │ ───────────────────────────── │
│ 插 │ │ XW 设计群  10:24 │ │              今天             │
│    │ │    收到，晚点… ② │ │  [林] 林一                     │
│    │ └──────────────────┘ │       新的界面壳我看了…         │
│    │   Web 重写小组       │                    我：好，我今… │
│    │   周末爬山（空会话） │ ───────────────────────────── │
│    │   …                  │  [ 输入消息                  ↑ ]│
│ 设 │                      │                               │
│ 账 │                      │                               │
└────┴──────────────────────┴───────────────────────────────┘
```

- 最左侧是窄导航栏：顶部为群聊、通讯录、插件，底部为放大的设置按钮和账号按钮。
- 会话栏：顶部的全圆角搜索框和圆形「新建群」按钮，下面是会话列表。
- 中间聊天区：群名/成员数、消息气泡、空状态、底部多行输入框。
- 输入框内部右下角是圆形向上箭头发送按钮；`Enter` 发送，`Shift + Enter` 换行。
- 多行输入时输入框自动向上增高，达到 160px 后固定高度并在内部滚动；圆角固定为 22px，滚动条隐藏上下箭头和边框。
- 设置、账号和群信息都是独立弹窗；群信息是宽度 min(920px, calc(100vw - 64px))、高度约 80vh 的居中大弹窗，不是右侧面板。
- 设置弹窗使用左侧分页导航：通知、消息、外观、连接、关于，带设置搜索；消息密度可实时切换紧凑模式。
- 群信息弹窗内部使用左侧二级导航：概览、成员、邀请、申请、角色权限、设置，内容区独立滚动。
- 群设置页可编辑群名称、群号和可见性；角色权限页可编辑角色 rank 与 18 项权限。游客只读，保存后同步会话列表和聊天头部。
- 游客默认只读：可以浏览，输入框、新建群、邀请等写操作会禁用并说明原因；账号弹窗提供登录/注册表单，认证仍由 MockChatGateway 模拟。
- 聊天区顶部有连接状态条，覆盖 connecting/reconnecting/degraded/offline；online 时隐藏。
- 通讯录、插件通过 ModuleHost 显示占位页；顶部栏已彻底移除。
- 工作区直接平铺到底，不再使用带外边距的悬浮圆角面板。

默认打开「XWechat 设计群」，可以看到 mock 消息；点「周末爬山」或搜索框旁的圆形加号可以看到居中空状态。空状态里的「发送第一条消息」会把焦点移到输入框。

## 技术栈

- TypeScript 源码，esbuild 打包成单个浏览器 IIFE（非 ESM）
- 原生 DOM API（`lib: ["ES2022", "DOM", "DOM.Iterable"]`）
- 最小 `Signal` + `Text` 函数内容自动订阅，实现局部响应式更新
- Node.js 内置测试运行器 + [happy-dom](https://github.com/capricorn86/happy-dom)（仅测试环境）
- Node.js 内置 HTTP 静态服务器（[`scripts/serve.mjs`](scripts/serve.mjs)，无运行时依赖）

开发依赖：`typescript`、`esbuild`、`tsx`、`happy-dom`、`@types/node`；构建产物没有运行时依赖。

## 目录结构

```text
web/
├── index.html                  # 页面壳 + 首屏底色兜底
├── package.json                # 独立脚本与开发依赖
├── tsconfig.json               # typecheck（含测试）
├── scripts/
│   ├── build.mjs               # esbuild 单文件 IIFE 打包
│   └── serve.mjs               # 无依赖静态服务器
├── src/
│   ├── component.ts            # 内部基类：DOM、修饰符、子节点、监听器生命周期
│   ├── signal.ts               # 最小 Signal + 依赖收集
│   ├── index.ts                # 对外导出
│   ├── components/             # Column / Row / Text / Button / IconButton / Input / TextArea
│   ├── app/
│   │   ├── app.ts              # 组合根：gateway + store/ui/settings + AppShell
│   │   ├── model/              # 领域类型：auth/chat/connection/group/ui
│   │   ├── gateway/
│   │   │   ├── chat-gateway.ts  # UI 依赖的最小数据端口
│   │   │   └── mock-chat-gateway.ts
│   │   ├── store.ts             # ChatStore：认证/连接/列表/消息/发送
│   │   ├── store/ui-store.ts    # UiStore：模块/弹层/群页签/抽屉
│   │   ├── store/settings-store.ts # SettingsStore：通知/消息/密度/重连
│   │   ├── components/          # 应用元件
│   │   │   ├── app-shell.ts     # 只负责编排主布局和 modal
│   │   │   ├── app-rail.ts
│   │   │   ├── module-host.ts   # chats + contacts/plugins 占位
│   │   │   ├── sidebar.ts / conversation-list.ts / conversation-item.ts
│   │   │   ├── chat-panel.ts / chat-header.ts / connection-banner.ts
│   │   │   ├── message-list.ts / message-item.ts / composer.ts
│   │   │   ├── account-panel.ts / settings-panel.ts / group-panel.ts
│   │   │   ├── group-settings-form.ts
│   │   │   ├── group-roles-editor.ts
│   │   │   ├── group-members-editor.ts
│   │   │   ├── group-invites-editor.ts
│   │   │   ├── group-applications-editor.ts
│   │   │   ├── settings-controls.ts / switch.ts / segmented-control.ts / dropdown.ts
│   │   │   ├── empty-state.ts / search-field.ts / drawer-backdrop.ts
│   │   │   ├── avatar.ts / badge.ts / icon.ts / app-icon-button.ts
│   │   │   └── index.ts
│   │   ├── mock.ts              # Mock fixture 数据
│   │   ├── styles.ts            # CSS 变量主题 + 全部界面样式（运行时注入）
│   │   └── icons.ts             # 内联线性 SVG 图标
│   └── main.ts                 # 入口：注入样式并挂载 #app
└── test/
    ├── dom.ts                  # happy-dom 测试环境
    ├── app.test.ts             # 界面壳挂载与交互测试
    ├── settings.test.ts        # Switch / SegmentedControl / SettingRow
    ├── store.test.ts           # ChatStore / MockGateway / UiStore
    ├── widgets.test.ts         # MessageItem / ConversationList / Composer / AppRail
    ├── component.test.ts       # 容器、链式修饰符、生命周期
    ├── controls.test.ts        # Button / IconButton / Input / TextArea / Text
    ├── signal.test.ts          # Signal 通知与取消订阅
    └── reactive.test.ts        # Text 与 Signal 的绑定生命周期
```

## 命令

要求 Node.js >= 22.5，与根项目一致。

```bash
cd web
npm install

npm run typecheck   # tsc 检查 src/ 和 test/
npm test            # Node test runner + happy-dom
npm run build       # esbuild 打包 dist/main.js（单文件 IIFE）
npm start           # 启动静态服务器，默认 http://localhost:5173
npm run dev         # 先 build 再 start
```

`npm start` 只负责提供已经构建好的文件，第一次运行前需要先 `npm run build`（或直接使用 `npm run dev`）。端口可通过 `PORT` 覆盖：

```bash
PORT=8080 npm start
```

页面入口是 [`index.html`](index.html)，通过普通 `<script src="./dist/main.js"></script>` 加载单文件产物，不需要浏览器 ESM 支持。`index.html` 只保留近黑底色作为首屏兜底；完整样式由 [`src/app/styles.ts`](src/app/styles.ts) 在启动时注入，因此 JS 单文件仍然是唯一需要构建的产物的主体。

## 主题与样式

所有颜色集中在 [`src/app/styles.ts`](src/app/styles.ts) 的 `:root` 中，通过 CSS 变量消费：

| 变量组 | 示例 | 用途 |
| --- | --- | --- |
| 背景 | `--xw-bg: #09090b`、`--xw-titlebar: #0f0f11`、`--xw-panel: #141416` | 页面、左侧导航、主内容区 |
| 文本 | `--xw-text`、`--xw-text-muted`、`--xw-text-faint` | 主文本、弱化说明、时间戳 |
| 边框 | `--xw-border`、`--xw-border-strong` | 极淡的 1px 边框 |
| 交互 | `--xw-hover`、`--xw-active`、`--xw-primary` | hover、当前会话、圆形主操作按钮 |
| 状态 | `--xw-success`、`--xw-warning`、`--xw-danger` | 预留的连接状态色 |
| 形状 | `--xw-radius-lg`、`--xw-radius-md`、`--xw-radius-sm` | 保留的圆角尺寸 token |

- 主色只有白色，没有额外强调色；不使用渐变或彩色阴影。
- 最左侧导航栏固定 56px，底部设置按钮更大，账号按钮在设置下方。
- 工作区直接平铺，没有外边距、圆角和悬浮阴影；导航、会话栏和聊天区之间只用 1px 分隔。
- 搜索框使用全圆角；输入框使用固定 `22px` 圆角，向上增高时圆角半径不变；发送按钮为圆形。
- 空状态、时间戳、预览文本全部使用低对比度灰，保持留白。
- 字号、数字输入和按钮都继承全局字体栈（Inter / 系统字体 / 中文回退）。

响应式断点：

- `860px` 以下：会话栏变成主内容区内的抽屉，由左侧导航的群聊按钮打开；聊天区占满宽度。
- `560px` 以下：左侧导航略收窄，隐藏成员数胶囊，缩小边距，输入区继续保留。
- 支持 `prefers-reduced-motion`，会关闭过渡动画。

## 应用元件组合

[`src/app/app.ts`](src/app/app.ts) 现在只是组合根：创建 `ChatStore` 和 `AppShell`，不再写布局、CSS class、事件或消息列表渲染。所有界面区域在 [`src/app/components/`](src/app/components/) 下各自封装：

| 元件 | 职责 |
| --- | --- |
| `AppShell` | 只负责编排 AppRail、ModuleHost 以及账号/设置/群信息三个独立 modal 和抽屉 |
| `ModuleHost` | chats 显示会话栏 + 聊天区；contacts/plugins 显示独立占位页 |
| `AccountPanel` | 独立账号弹窗：登录/注册表单、游客/登录中/已登录状态、退出登录，关闭后焦点归还账号按钮 |
| `GroupPanel` | 独立居中大弹窗（不是右侧 panel）：min(920px, calc(100vw - 64px))、约 80vh；左侧概览/成员/邀请/申请/角色权限/设置，右侧内容区独立滚动 |
| `GroupSettingsForm` | 设置页编辑表单：群名称、群号、可见性；加载/保存/取消/错误态和游客只读 |
| `GroupRolesEditor` | 角色权限页：角色列表、新建/删除角色、rank、18 项权限、默认成员/访客/前任群主角色绑定 |
| `GroupMembersEditor` | 成员列表：成员当前角色、下拉框切换角色和游客只读 |
| `GroupInvitesEditor` | 邀请列表示例：邀请码、创建人、有效期 |
| `GroupApplicationsEditor` | 入群申请列表示例：申请人、留言、时间和待处理状态 |
| `ConnectionBanner` | 聊天区顶部细状态条；online 隐藏，其余状态显示并带重试 |
| `AppRail` | 最左侧 56px 导航：群聊/通讯录/插件，底部设置（更大）和账号；`.onXxx()` 注册事件 |
| `Sidebar` | 顶部全圆角搜索框 + 圆形新建群按钮、`ConversationList` |
| `SearchField` | 搜索图标 + Input；创建后用 `.onQuery()` 注册查询监听，另有 `clear()` / `focus()` |
| `ConversationList` | 自己订阅 query/activeId/listState，处理 loading/empty/search-empty/error 并重建条目；`.onSelect()` |
| `ConversationItem` | 单条会话，含高亮、未读数、键盘选择；`.onSelect()` 监听选中 |
| `ChatPanel` | 组装 `ConnectionBanner`、`ChatHeader`、`MessageList`、`Composer` |
| `ChatHeader` | 当前群头像、群名、成员数和群信息入口 |
| `MessageList` | 自己订阅消息页，处理无会话/loading/error/empty、日期分隔、发送中/失败；`.onEmptyAction()` |
| `MessageItem` | 单条消息的独立元件，可脱离列表复用 |
| `EmptyState` | 图标、标题、弱化说明和可选操作按钮；`.onAction()` 注册操作 |
| `Composer` | 多行草稿、自动增高到 160px 后内部滚动、游客/离线时禁用并显示原因、右下角箭头发送、Enter 发送 / Shift+Enter 换行；`.onSend()` |
| `SettingsPanel` | 独立居中设置弹窗：左侧分页 + 搜索；搜索结果直接显示设置控件和路径，不跳转页面 |
| `SettingRow` / `SettingsSection` | 设置行/分区布局：标题、说明和右侧控件，支持 stacked 输入行 |
| `Switch` | `role=switch` 开关，支持 `.onChange()` / `.setChecked()` |
| `SegmentedControl` | 支持任意数量枚举项的黑白分段选择，白色滑块平滑移动 |
| `Dropdown` | 自定义下拉框：浮动 listbox、暗色样式、键盘导航、点击外部关闭；用于角色选择 |
| `DrawerBackdrop` | 窄屏抽屉遮罩；`.onClose()` 注册关闭 |
| `Avatar` / `Badge` / `Icon` | 可复用的小元件 |
| `AppIconButton` | 在通用 `IconButton` 上绑定应用图标表和 `xw-icon-button` 样式 |

继承关系也是统一的：

- `IconButtonComponent extends ButtonComponent`，保留按钮行为，只改内容与可访问名称。
- `AppIconButtonComponent extends IconButtonComponent`，补上应用图标名和图标按钮样式。
- `BadgeComponent extends TextComponent`。
- 区域/条目元件继承 `ColumnComponent` 或 `RowComponent`，在构造函数里通过 `buildChildren()` 声明自己的子元件。
- `AppShellComponent extends ColumnComponent`，整个应用本身也是一个元件。

因此业务代码不再写“传统 HTML”：`app.ts` 中没有 `querySelector`、`classList`、`innerHTML`、`element.style` 或手写标签；这些细节都留在对应的元件实现里。

### 事件注册

事件监听不通过构造函数传入，而是元件创建后用 `.onXxx()` 链式注册：

```ts
const rail = AppRail()
  .onChats(() => openChats())
  .onContacts(() => openContacts())
  .onPlugins(() => openPlugins())
  .onSettings(() => ui.openPanel('settings'))
  .onAccount(() => ui.openPanel('account'));

const sidebar = Sidebar(store)
  .onConversationSelect(() => setDrawerOpen(false))
  .onNewGroup(() => createGroup());

const composer = Composer().onSend((text) => {
  store.sendMessage(text);
});

const empty = EmptyState({
  title: '还没有消息',
  description: '发送第一条消息。',
  actionLabel: '开始',
}).onAction(() => composer.focus());
```

- `AppRail`：`.onChats()` / `.onContacts()` / `.onPlugins()` / `.onSettings()` / `.onAccount()`
- `Sidebar`：`.onConversationSelect()` / `.onNewGroup()`
- `ConversationList` / `ConversationItem`：`.onSelect()`
- `MessageList`：`.onEmptyAction()`
- `EmptyState`：`.onAction()`
- `SearchField`：`.onQuery()`
- `Composer`：`.onSend()`
- `ChatPanel`：`.onGroupInfo()`（由 ModuleHost 转发，打开群信息大弹窗）
- `SettingsPanel` / `AccountPanel` / `GroupPanel` / `DrawerBackdrop`：`.onClose()`

这些方法都返回 `this`，重复调用会替换上一个监听。构造函数只接收数据、`ChatStore` 或 `UiStore`，不接收回调；组合根和父元件在创建完成后负责接线。

## 数据与状态

### 领域类型

[`src/app/model/`](src/app/model/) 不依赖 DOM、gateway 或 Signal，定义：

- `AuthState` / `AuthSession`
- `ConnectionState`
- `ConversationSummary`
- `ChatMessage` / `MessagePage` / `MessageViewState`
- `GroupInfo` / `GroupMember` / `GroupInvite` / `GroupApplication` / `GroupSettings`
- `ModuleId` / `PanelId` / `GroupTab`

### `ChatGateway` 与 `MockChatGateway`

[`src/app/gateway/chat-gateway.ts`](src/app/gateway/chat-gateway.ts) 是 UI 依赖的最小数据端口：

- 连接：`start()` / `connect()` / `disconnect()`
- 认证：`enterGuest()` / `login()` / `register()` / `logout()`
- 会话/消息：`listConversations()` / `loadMessages()` / `sendMessage()` / `markRead()` / `createGroup()`
- 群设置：`loadGroupSettings()` / `updateGroupSettings()`
- 角色权限：`loadGroupRoles()` / `updateGroupRoles()` / `createGroupRole()` / `deleteGroupRole()`
- 角色绑定：`updateGroupRoleBindings()`
- 成员：`loadGroupMembers()` / `updateMemberRole()`
- 事件：`subscribe()`，未来接收 message/conversation/connection/auth 推送

[`MockChatGateway`](src/app/gateway/mock-chat-gateway.ts) 用内存 fixture 实现同一端口，支持：

- `seed`、`auth`、`connection`
- `listError` / `messagesError` / `sendError` / `connectError` / `loginError` / `registerError`
- 游客写操作会抛错，登录后才能发送/建群/改群设置
- 发送成功后更新会话摘要；改群名后同步会话摘要并发出事件

UI 组件不 import `src/gateway`、不接触 WebSocket、不拼 Store path。以后新增 `RemoteChatGateway` 时只替换端口实现。

### `ChatStore`

[`src/app/store.ts`](src/app/store.ts) 是 UI 唯一依赖的聊天门面，主要 Signal：

```ts
auth: Signal<AuthState>;
connection: Signal<ConnectionState>;
conversations: Signal<readonly ConversationSummary[]>;
activeId: Signal<string | null>;
query: Signal<string>;
listState: Signal<ConversationListState>;
messagesByConversation: Signal<Readonly<Record<string, MessageViewState>>>;
sendError: Signal<string | null>;
groupSettings: Signal<Readonly<Record<string, GroupSettings>>>;
groupSettingsError: Signal<string | null>;
groupRoles: Signal<Readonly<Record<string, GroupRolesSettings>>>;
groupRolesError: Signal<string | null>;
groupMembers: Signal<Readonly<Record<string, readonly GroupMember[]>>>;
groupMembersError: Signal<string | null>;
```

动作：

- `start()`：连接 gateway、加载认证/会话、自动打开第一条会话并加载消息。
- `select(id)`：切换会话，按需加载消息并写已读。
- `loadMessages(id, older)` / `loadOlderMessages()`：初载和历史上翻。
- `sendMessage(text)`：先插入 `sending` 乐观消息，成功后变 `sent`，失败变 `failed`；失败文本保留并支持 `retryMessage()`。
- `createGroup(name)`：登录且在线时创建群聊。
- `loadGroupSettings(id)` / `saveGroupSettings(id, settings)`：加载和保存群名称、群号、可见性；保存成功后同步会话名。
- `loadGroupRoles(id)` / `saveGroupRoles(id, settings)`：加载和保存角色 rank、权限和默认绑定。
- `createGroupRole(id, name, rank)` / `deleteGroupRole(id, name)`：新建和删除角色，删除前检查使用中角色。
- `updateGroupRoleBindings(id, bindings)`：更新成员/访客/前任群主默认角色。
- `loadGroupMembers(id)` / `updateMemberRole(id, userId, role)`：成员列表和成员角色分配。
- `login()` / `register()` / `enterGuest()` / `logout()`：账号状态。
- `reconnect()`：连接状态条上的重试入口。
- `canWrite` / `sendBlockedReason` / `writeBlockedReason`：游客、离线、无会话等写操作限制。

游客默认可以浏览会话和消息；输入框、新建群等写操作禁用，并在 placeholder/title 中说明原因。

### `UiStore`

[`src/app/store/ui-store.ts`](src/app/store/ui-store.ts) 维护纯 UI 状态：

```ts
activeModule: Signal<'chats' | 'contacts' | 'plugins'>;
panel: Signal<'none' | 'account' | 'settings' | 'group'>;
groupTab: Signal<'overview' | 'members' | 'invites' | 'applications' | 'roles' | 'settings'>;
sidebarOpen: Signal<boolean>;
```

`panel` 是单值：账号、设置、群信息三个弹窗互斥，AppShell 只负责根据它打开/关闭组件并管理焦点。

### `SettingsStore` 与设置控件

[`src/app/store/settings-store.ts`](src/app/store/settings-store.ts) 保存当前界面的偏好状态：

- `desktopNotifications` / `messageSound` / `readReceipts` / `autoReconnect`：布尔开关。
- `density`：`comfortable` / `compact`；紧凑模式会给根节点加 `xw-compact` class，减少会话和消息间距。

设置弹窗使用左侧页签导航和搜索，每个页签独立滚动：通知、消息、外观、连接、关于。搜索会跨页匹配标题、说明和关键词；结果直接显示可操作的设置行，并在上方显示“设置 / 页签 / 选项”路径，不需要跳转页面。

设置弹窗使用一套可复用控件：

- [`Switch`](src/app/components/switch.ts)：`role=switch`，`.onChange()`、`.setChecked()`。
- [`SegmentedControl`](src/app/components/segmented-control.ts)：任意数量枚举项、黑白滑块平滑切换。
- [`Dropdown`](src/app/components/dropdown.ts)：自定义触发器 + 浮层 listbox，支持键盘导航和点击外部关闭，用于成员角色和默认角色绑定。
- [`SettingRow` / `SettingsSection`](src/app/components/settings-controls.ts)：标题、说明和右侧控件；`stacked` 用于表单输入行。

通知、声音、已读回执、自动重连目前只更新本地状态，尚未接入系统能力或 Gateway；密度已实际作用于界面。

### 群信息弹窗

[`GroupPanel`](src/app/components/group-panel.ts) 是独立居中大弹窗，不是右侧 panel：

- 桌面：`min(920px, calc(100vw - 64px))`，高度约 `80vh`
- 窄屏：全屏
- 内部：左侧二级导航（概览/成员/邀请/申请/角色权限/设置）+ 右侧独立滚动内容
- 角色权限页使用左侧角色列表 + 右侧权限编辑区域，18 项权限分组展示并独立滚动
- 打开聚焦关闭按钮；关闭前把焦点还给聊天头部的群信息按钮；`inert` / `aria-hidden` / Escape 与设置、账号弹窗一致

### 群设置编辑

[`GroupSettingsForm`](src/app/components/group-settings-form.ts) 挂在群信息弹窗的“设置”页签：

- 加载并编辑群名称、群号、可见性。
- 支持 dirty 状态、保存/取消、保存中、已保存和错误提示；保存按钮只在有修改时可用。
- 群名称保存后同步会话列表和聊天头部；游客只读并显示原因。
- 群号留空表示清除，非空至少 11 个字符。

### 群角色、权限与成员

[`GroupRolesEditor`](src/app/components/group-roles-editor.ts) 挂在“角色权限”页签，权限清单来自后端 `GroupStore` 的 18 个权限 key：

- 角色：群主、管理员、成员、访客；默认 rank 分别为 1000 / 100 / 10 / 0。
- 群主固定拥有全部 18 项权限，rank 1000，不可编辑。
- 管理员默认 14 项、成员默认 6 项、访客默认 2 项；`applications.apply` 默认没有任何角色拥有。
- 编辑非群主角色的 rank（0–999、整数、不能重复）和权限开关。
- 新建角色：输入名称和 rank，从空权限开始。
- 删除角色：群主、正在被成员使用、或作为默认成员/访客/前任群主角色使用的角色不能删除。
- 默认角色绑定：成员角色、访客角色、前任群主角色，使用自定义下拉框。
- 支持角色切换、dirty 状态、保存/取消、保存中、已保存、错误提示和游客只读。

[`GroupMembersEditor`](src/app/components/group-members-editor.ts) 挂在“成员”页签：

- 显示成员头像、名称和当前角色。
- 非群主成员通过自定义下拉框直接切换角色；群主锁定。
- 角色选项来自当前角色表，排除群主角色和访客默认角色。

当前 Mock 仍未模拟后端“非群主只能修改低于自己 rank 的角色、且权限必须是自身权限子集”的限制。

### 之后的 Gateway 接入点

已只读查看 `src/gateway`：真实链路是 `/ws` 上的 `call/return/event` 帧，认证走 `/account/*`，群数据在 Store 路径下。后续可基于这些能力实现 `RemoteChatGateway`，把：

- 连接/认证状态映射到 `AuthState` / `ConnectionState`
- 会话和消息快照映射到 `ConversationSummary` / `ChatMessage`
- `sendMessage` 映射到 call + ack/事件
- 未读、消息顺序、权限错误码由主会话确认后补进端口

UI 和元件层不需要因此改动。

## 元件层

### 链式 Builder

`Column`、`Row`、`Text`、`Button`、`IconButton`、`Input` 都是工厂函数。容器接收一个同步执行的 children 回调，回调内创建的元件会按声明顺序自动追加到父容器：

```ts
import { Button, Column, FontWeight, Row, Signal, Text } from './index.js';

const count = new Signal(0);

const page = Column({ space: 20 }, () => {
  Text('计数器').fontSize(32).fontWeight(FontWeight.Bold);

  Text(() => `当前计数: ${count.value}`)
    .fontSize(24)
    .fontWeight(FontWeight.Bold);

  Row({ space: 15 }, () => {
    Button('增加').onClick(() => {
      count.update((value) => value + 1);
    });

    Button('重置').onClick(() => {
      count.value = 0;
    });
  });
})
  .padding(30)
  .width('100%');

page.mount(document.querySelector('#app')!);
```

说明：

- 根元件（如这里的 `page`）在 children 回调之外创建，需要自己调用 `mount()`。
- 在 children 回调内创建的元件会自动加入当前容器；回调按顺序同步执行，因此 DOM 顺序与声明顺序一致。
- 回调内创建的元件由父元件统一管理，不要再对它单独调用 `mount()`/`unmount()`。
- 容器可省略 options：`Column(() => { ... })`；也可以完全空：`Column()`。
- 这是 ArkUI `Column({...}) { ... }` 在 TypeScript 中合法的等价写法。
- `Component` 基类也对外导出，但构造函数是 `protected`；日常使用上述工厂函数即可。

界面元件不再在 `app.ts` 里手动加 class，而是把结构、class、属性写进元件自己的构造函数；事件监听则在创建后用 `.onXxx()` 注册。

### 元件级样式与子元件

`Component` 提供了一组链式方法，子类构造时直接使用：

```ts
class MessageItemComponent extends RowComponent {
  constructor(message: ChatMessage) {
    super({ space: 9 });
    this.className('xw-message')
      .attr('data-testid', 'message-item')
      .style('align-items', 'flex-start');

    this.buildChildren(() => {
      Avatar(message.initials, 'sm');
      // ...消息正文
    });
  }
}
```

- `.className(...names)`：添加一个或多个 class，支持空格分隔，重复调用累加。
- `.toggleClass(name, force?)`：切换 class，可显式传入 `true` / `false`。
- `.attr(name, value)`：设置任意 HTML 属性，例如 `aria-*`、`role`、`data-*`。
- `.style(property, value)`：设置任意 CSS 属性，数字按 px。
- `buildChildren(callback)`：`protected` 方法，子类在构造函数里声明自己的子元件。
- 动态列表在 builder 回调外重建条目时，需要把条目创建放到 `withoutParent()`（`component.ts` 内部 API）里，避免条目被误登记到外层 builder；`ConversationList` / `MessageList` 已经这样处理。
- 颜色仍然集中在 `styles.ts` 的 CSS 变量中，但“这个元件有哪些 class、属性和结构”由元件自己负责。

### Signal 与响应式 Text

`Signal` 是一个最小响应式值容器，实现在 [`src/signal.ts`](src/signal.ts)：

```ts
import { Signal } from './index.js';

const count = new Signal(0);

count.value; // get
count.value = 1; // set
count.update((value) => value + 1); // update

const unsubscribe = count.subscribe((value) => {
  console.log('count:', value);
});
unsubscribe(); // 取消订阅
```

- 只有值实际变化才通知；判断使用 `Object.is`，因此相同值或相同对象引用不会触发。
- `subscribe()` 不会立即回调，返回幂等的取消订阅函数。
- `update()` 基于当前值计算，写回后的值会按同样的规则通知。

`Text` 的内容可以直接传函数。函数执行期间读取的 `signal.value` 会被自动记录为依赖：

```ts
const count = new Signal(0);

const countText = Text(() => `当前计数: ${count.value}`)
  .fontSize(24)
  .fontWeight(FontWeight.Bold);

count.update((value) => value + 1); // countText 自动更新
```

绑定生命周期：

- 创建时立即计算一次并写入 DOM。
- `mount()` 时订阅函数中读取过的 Signal；如果 unmount 期间值有变化，挂载时会先重新计算一次。
- `unmount()` 时取消所有订阅，之后 Signal 变化不会写 DOM。
- 重新 `mount()` 时重新计算并恢复订阅，不会重复绑定。
- `dispose()` 后取消订阅，不再更新，也不会留下监听器。
- 支持同时依赖多个 Signal；只有相关 Signal 变化时才更新该 `Text` 的 `textContent`。
- 不是 Virtual DOM，也不是全量重渲染，只做文本节点级绑定。

界面中的聊天标题、成员数、连接状态和会话计数都使用了这种函数内容绑定；`ConversationList` / `MessageList` 则各自订阅 store，并在内部重建可复用的小块组件。

### Column / Row

```ts
Column({ space: 20 }, () => {
  Text('第一行');
  Text('第二行');
});

Row({ space: 15 }, () => {
  Button('确定');
  Button('取消');
});
```

- `Column` 默认 `display: flex; flex-direction: column`。
- `Row` 默认 `display: flex; flex-direction: row; align-items: center`。
- `space` 对应 CSS `gap`，数字按 px 处理，也可传 `'1rem'` 这类字符串。
- 支持链式调整：`.space(20)`、`.padding(30)`、`.width('100%')` 等。

### Text / Button / IconButton / Input / TextArea

```ts
const title = Text('标题').fontSize(32).fontWeight(FontWeight.Bold);
title.text('新的标题');

Button('保存').onClick(() => {
  save();
});

const settings = IconButton(
  '<svg viewBox="0 0 24 24" aria-hidden="true">...</svg>',
  '打开设置',
).onClick(() => {
  openSettings();
});

settings.icon('<svg viewBox="0 0 24 24" aria-hidden="true">...</svg>');
settings.label('关闭设置');

const input = Input({
  placeholder: '请输入名字',
  value: 'Ada',
}).onInput(() => {
  console.log(input.value);
});

input.value = 'Grace';
input.inputElement; // HTMLInputElement

const textArea = TextArea({
  placeholder: '输入消息',
  rows: 1,
}).onInput(() => {
  console.log(textArea.value);
});

textArea.value = '第一行\n第二行';
textArea.textAreaElement; // HTMLTextAreaElement
```

- `Text(content)`：内容为字符串、数字，或返回字符串/数字的函数，默认渲染为 `span`。
- `.text(content)`：更新内容并返回 `this`；函数内容会重新建立 Signal 依赖。
- `Button(label)`：生成 `button[type=button]`；`.onClick(handler)` 重复调用会替换上一个回调。
- `IconButton(icon, label?)`：继承 `Button` 的纯图标按钮。`icon` 是可信的 SVG/markup 字符串，写入按钮的 `innerHTML`；`label` 同时设置 `aria-label` 和 `title`。`.icon(markup)` / `.label(text)` 可链式更新，`label('')` 会移除可访问名称。
- `Input(options | placeholder)`：单行输入，支持 `placeholder`、`value`、`type`；`.onInput()` / `.onChange()` 重复调用会替换同类回调。
- `TextArea(options | placeholder)`：多行输入，支持 `placeholder`、`value`、`rows` 和相同的 `.onInput()` / `.onChange()` 生命周期。
- `.value` 读写输入值；`.inputElement` / `.textAreaElement` / `.buttonElement` 返回收窄后的原生元素。

界面壳最左侧导航、搜索栏旁的圆形新建群按钮和输入框内的箭头发送按钮都使用 `IconButton` / `AppIconButton`；空状态的操作按钮使用 `Button`。

### 链式修饰符

所有修饰符都返回 `this`，数字自动补 `px`，字符串原样写入 CSS：

| 方法                      | CSS 属性           | 示例                           |
| ------------------------- | ------------------ | ------------------------------ |
| `.padding(value)`         | `padding`          | `.padding(30)`                 |
| `.margin(value)`          | `margin`           | `.margin('1rem')`              |
| `.width(value)`           | `width`            | `.width('100%')`               |
| `.height(value)`          | `height`           | `.height(48)`                  |
| `.fontSize(value)`        | `font-size`        | `.fontSize(24)`                |
| `.fontWeight(value)`      | `font-weight`      | `.fontWeight(FontWeight.Bold)` |
| `.color(value)`           | `color`            | `.color('#0969da')`            |
| `.fontColor(value)`       | `color`            | `.fontColor('#57606a')`        |
| `.backgroundColor(value)` | `background-color` | `.backgroundColor('#fff')`     |
| `.borderRadius(value)`    | `border-radius`    | `.borderRadius(12)`            |
| `.space(value)`           | `gap`              | `.space(20)`                   |
| `.className(...names)`    | class list         | `.className('xw-card is-active')` |
| `.toggleClass(name, force?)` | class toggle    | `.toggleClass('is-open', true)` |
| `.attr(name, value)`      | HTML attribute     | `.attr('aria-selected', 'true')` |
| `.style(property, value)` | inline style       | `.style('align-items', 'stretch')` |

`FontWeight` 是可导入的枚举：`Lighter`、`Normal`、`Regular`、`Medium`、`SemiBold`、`Bold`、`Bolder`。

## 生命周期与监听器

| 成员                        | 行为                                                            |
| --------------------------- | --------------------------------------------------------------- |
| `mount(parent?)`            | 挂到父节点（默认 `document.body`），绑定监听并激活子元件。      |
| `unmount()`                 | 解绑监听、停用子元件、移除根元素；幂等，可再次 `mount()`。      |
| `dispose()`                 | 永久解绑监听、递归 dispose 子元件并释放根元素；之后不可再使用。 |
| `isMounted` / `parent`      | 当前挂载状态和父节点。                                          |
| `isDisposed`                | 是否已 dispose。                                                |
| `on(type, listener, opt?)`  | 根元素自定义事件，链式返回 `this`。                             |
| `listen(target, type, ...)` | 任意 `EventTarget` 事件，链式返回 `this`。                      |

监听器生命周期：

- `mount()` 绑定，`unmount()` 解绑，重新 `mount()` 只重新绑定一次。
- 同一父节点重复 `mount()` 幂等，不会重复插入节点或重复绑定事件。
- `Button.onClick()` / `Input.onInput()` / `Input.onChange()` 都走同一套监听器管理。
- `on()` / `listen()` 的 `options` 会透传给 `addEventListener`，支持 `{ once: true }` 等选项。
- 函数内容的 `Text` 使用同一套挂载生命周期管理 Signal 订阅：挂载订阅、卸载取消、dispose 清理。
- `dispose()` 是终止状态：监听、子元件、根元素全部清理，之后 `mount()`/`element`/修饰符会抛错。

界面壳中，`AppShell` 通过 `this.listen(document, ...)` 注册文档级点击/Escape 监听，随根元件生命周期清理；`AppHandle.dispose()` 委托 `AppShell.dispose()`，`ConversationList` / `MessageList` 则在各自的 `onDispose()` 中清理动态条目和 store 订阅。

## 测试

测试使用 happy-dom 提供 `document` / `HTMLElement` / 原生控件构造器，共 58 个测试。

[`test/app.test.ts`](test/app.test.ts) 覆盖界面壳：

- 游客默认只读、登录/注册表单、校验与登录错误态；
- 登录后解锁输入和新建群；
- 会话切换、消息加载、空状态、发送/Enter/Shift+Enter、发送失败与重试；
- 搜索过滤与搜索空态、列表加载失败、消息加载失败、空列表、离线连接状态；
- 设置/账号/群信息三个弹窗互斥、焦点归还、inert、Escape；
- 群信息大弹窗的页签；群设置编辑、保存和游客只读；角色新建/删除/默认绑定、18 项权限编辑和成员角色分配；通讯录/插件 ModuleHost 切换；
- 设置分页导航、设置搜索和搜索结果跳转；
- 窄屏抽屉；
- `dispose()` 清空界面并释放 store。

元件层与组件测试：

- [`test/component.test.ts`](test/component.test.ts)：Column/Row 子节点顺序、省略 options 的回调、链式修饰符、`className`/`attr`/`style`/`toggleClass`、重复 mount/unmount、子元件挂载状态、on/listen 生命周期、dispose。
- [`test/controls.test.ts`](test/controls.test.ts)：Button/IconButton/Input/TextArea/Text 的元素类型、链式事件、图标与可访问名称、卸载后监听失效、输入值读写、onClick 替换。
- [`test/widgets.test.ts`](test/widgets.test.ts)：`MessageItem` 状态渲染、`ConversationList` 订阅/高亮/过滤、`Composer` 自动增高与最大高度滚动、`AppRail` 的 `onXxx` 事件和选中态、`EmptyState`。
- [`test/store.test.ts`](test/store.test.ts)：`ChatStore` 启动加载、游客写限制、登录后发送/建群、群设置、角色权限/创建/删除/绑定、成员角色、失败消息、列表/消息错误状态和 `UiStore`。
- [`test/settings.test.ts`](test/settings.test.ts)：`Switch`、`SegmentedControl`、`Dropdown`、`SettingRow` / `SettingsSection` 的状态与事件。
- [`test/signal.test.ts`](test/signal.test.ts)：变化通知、相同值不通知、取消订阅。
- [`test/reactive.test.ts`](test/reactive.test.ts)：Text 自动更新、多 Signal 依赖、unmount 停止更新、重新 mount 恢复、嵌套元件生命周期、dispose 后停止更新。

```bash
cd web
npm test
```

## 构建

[`scripts/build.mjs`](scripts/build.mjs) 先清空 `dist/`，再用 esbuild：

- `bundle: true`
- `format: 'iife'`
- `platform: 'browser'`
- `target: 'es2022'`
- 输出单个 `dist/main.js` 和 source map

```bash
cd web
npm run build
find dist -maxdepth 1 -type f
# dist/main.js
# dist/main.js.map
```

主题 CSS 作为字符串打包进 `main.js`，由 `main.ts` 在启动时注入 `<style data-xwechat-styles>`，所以运行时仍然只需要一个 JS 文件。

## 重构方案

当前代码已经有明显的职责混层和技术债。完整拆分方案、同源复用清单、目标目录和分阶段迁移计划见：

- [`docs/REFACTOR.md`](docs/REFACTOR.md)

## 与根项目的关系

`web/` 目前是独立的小项目，有自己的 `package.json` 和依赖，不是根项目的 npm workspace；根目录的 `build`/`typecheck`/`lint`/`test` 不会自动包含它。本目录的改动没有触及 `src/kernel`、`src/gateway`、`src/stores`。

`dist/` 和 `node_modules/` 已被根目录 `.gitignore` 覆盖，不进入版本库。

## 已知限制与下一步

- 仅使用本地 MockChatGateway，不连接真实 Gateway，也没有持久化；刷新页面会恢复 seed 数据。
- 账号表单已接入 MockChatGateway，但没有真实后端、会话持久化和完整错误码处理。
- 群信息弹窗已完成大弹窗和页签；邀请/申请页塞入了示例数据，但还没有审批/邀请操作。群设置可编辑名称/群号/可见性；成员页可分配角色；角色权限页支持新建/删除角色、rank、18 项权限和默认角色绑定。Mock 尚未模拟群主/管理员只能修改低 rank 角色和权限子集的限制；后端目前没有独立删除角色接口，删除逻辑先在 Mock 中实现。
- 通讯录/插件只有 ModuleHost 占位页，没有列表数据和交互。
- 消息发送支持 sending/sent/failed/retry、游客禁用和连接错误条；还没有做服务端历史分页的滚动触发、新消息浮标和“不抢滚动”策略。
- 设置已分页并支持搜索；消息密度实际作用到界面，通知/声音/已读回执/自动重连只是本地 UI 状态，尚未接入系统能力或 Gateway，也未持久化。
- 窄屏抽屉用 CSS 断点 + `UiStore.sidebarOpen` 控制，不监听 resize 做复杂布局。

下一轮优先：

1. 实现 `RemoteChatGateway`，把真实 `/ws` call/event 映射到现有端口；
2. 补账号会话持久化和真实认证错误码映射（表单与状态已就绪）；
3. 让 Mock 模拟群主/管理员只能修改低 rank 角色和权限子集的限制；
4. 让邀请/申请接入 mock 数据并补交互；
5. 补消息历史分页、新消息浮标和滚动策略；
6. 补通讯录/插件真实模块页面。
