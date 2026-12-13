# XWechat Web 重构方案

> **执行状态（2026-12-13）：已完成全量重写。** 旧 `app/components`、`store.ts`、gateway 和中央 `styles.ts` 已删除；`core` 也重新实现。实际结构、运行方式和当前限制以 [`README.md`](../README.md) 为准。
>
> 本文档保留为重构前的诊断和目标设计记录。下面提到的文件路径、行数和“未完成项”属于重写之前的状态，不再代表当前代码。
>
> 结论：重写前代码能跑、测试全绿，但结构已经明显乱了。主要问题不是“文件多”，而是**职责混层**：弹窗壳、业务状态、表单草稿、数据适配、CSS、搜索索引都堆在少数几个大文件里。
>
> 重写采用了文档里的核心方向：元件内样式、统一 `ModalFrame`、拆分 store、群角色页左右独立滚动。但没有按阶段迁移，而是直接删旧重建。

---

## 0. 重写后架构（当前）

### 0.1 目录

```text
web/src/
├── core/
│   ├── component.ts
│   ├── signal.ts
│   ├── style.ts
│   └── components/        # Column/Row/Text/Button/Input/TextArea
├── ui/theme.ts            # 只放 tokens/reset
├── app/
│   ├── model/
│   ├── gateway/
│   ├── stores/
│   │   ├── session.ts
│   │   ├── chat.ts
│   │   ├── group.ts
│   │   ├── settings.ts
│   │   └── ui.ts
│   ├── ui/
│   │   ├── primitives.ts  # Icon/Avatar/Badge/EmptyState/ModalFrame
│   │   ├── controls.ts    # Switch/Segmented/Dropdown/SearchField/SettingRow
│   │   └── action-menu.ts
│   ├── features/
│   │   ├── shell/
│   │   ├── chat/
│   │   ├── account/
│   │   ├── settings/
│   │   └── group/
│   ├── controller.ts
│   └── app.ts
└── main.ts
```

### 0.2 样式模型

- 全局只剩 `ui/theme.ts` 的 tokens/reset。
- 每个元件在模块内调用 `registerStyle(key, css)`。
- 样式按 key 只注入一次。
- class 名带元件前缀，不使用父组件后代选择器改子组件。
- 布局使用 class 和 CSS 变量，不再用 inline `display` 作为主要布局手段。
- 支持 hover/focus/媒体查询/keyframes。

### 0.3 统一弹窗

`ModalFrame` 统一处理：

- overlay、dialog、`aria-modal`、`inert`
- `md / lg / xl`
- 外部点击关闭
- 打开/关闭动画（opacity + translate + scale）
- 移动端铺满

账号、设置、群信息、加入群聊是不同业务弹窗，共享壳和 `DialogHeader`，不共享业务状态。

### 0.4 状态边界

| Store | 职责 |
|---|---|
| `SessionStore` | auth、connection、canWrite |
| `ChatStore` | conversations、messages、send、createGroup |
| `GroupStore` | group settings/roles/members/invites/apps |
| `SettingsStore` | 客户端偏好 |
| `UiStore` | module、panel、groupTab、sidebar |

`AppController` 只组装和启动。

### 0.5 群角色页

- 左栏角色列表独立 `overflow-y`。
- 右栏角色详情独立 `overflow-y`。
- 父级群信息 body 在 roles 页签下不滚动（`.is-roles`）。
- 支持 rank、18 权限、默认角色绑定、新建、删除。
- 角色删除仍由 gateway 校验成员使用和默认绑定。

### 0.6 验证

```text
npm run typecheck  ✅
npm test           ✅ 7/7
npm run build      ✅
dist/main.js       203,327 bytes
```

### 0.7 仍未完成

- 没有真实后端；加入群聊只提交 UI 状态。
- 设置了 owner/admin 权限子集限制尚未完整实现。
- 设置偏好只保存在内存。
- 只有深色主题。
- 邀请/申请没有创建和审批动作。

---

## 1. 重写前规模

重写前：

| 文件 | 行数 | 说明 |
|---|---:|---|
| `web/src/app/styles.ts` | 2269 | 所有主题、布局、控件、群、设置、账号样式 |
| `web/src/app/components/group-roles-editor.ts` | 971 | 角色列表、创建/删除、rank、18 权限、绑定、校验、保存 |
| `web/src/app/store.ts` | 905 | 认证、连接、会话、消息、群设置、角色、成员、邀请、申请 |
| `web/src/app/gateway/mock-chat-gateway.ts` | 880 | 所有领域 Mock 和所有错误注入 |
| `web/src/app/components/settings-panel.ts` | 521 | 设置 schema、分页、搜索、控件、DOM 搬移 |
| `web/src/app/components/account-panel.ts` | 428 | 弹窗壳、账号状态、登录/注册表单 |
| `web/src/app/components/group-settings-form.ts` | 417 | 弹窗内容、异步加载、草稿、校验、保存 |
| `web/src/app/components/group-panel.ts` | 318 | 弹窗外壳、导航、页面生命周期 |
| `web/src/app/components/dropdown.ts` | 328 | 触发器、浮层、定位、键盘、外部点击、全局监听 |
| `web/src/app/components/group-members-editor.ts` | 246 | 成员列表、角色修改、异步状态 |
| `web/src/app/components/app-shell.ts` | 242 | 布局、导航、弹窗编排、焦点、快捷键 |

这些数字不是硬指标，但已经能说明问题：一个 `group-roles-editor` 同时承担了至少 7 种职责。

---

## 2. 主要问题

### P0：职责混层

| 现象 | 证据 | 影响 |
|---|---|---|
| 弹窗壳重复三遍 | `account-panel.ts`、`settings-panel.ts`、`group-panel.ts` 各自实现 `setOpen`、`inert`、`aria-hidden`、遮罩点击、关闭焦点 | 修一次无障碍问题要改三处，容易不一致 |
| `ChatStore` 成为万能 store | 同文件维护 auth、connection、conversation、message、group settings、roles、members、invites、applications | 任何群功能变更都碰这个 905 行文件，测试和类型耦合严重 |
| MockGateway 成为万能 Mock | 同文件实现所有领域行为、校验、错误注入、示例数据 | UI 设计被 Mock 的实现细节牵着走，新增 UI 场景成本高 |
| 角色页职责过多 | `group-roles-editor.ts` 同时做角色列表、创建、删除、权限、绑定、保存、加载状态 | 971 行，单个功能改动风险高 |
| 设置搜索靠搬 DOM | `settings-panel.ts` 在搜索时把 `SettingRow.element` 从 page 搬到 results，再搬回 | 依赖 DOM 顺序/挂载状态，难测试、难新增设置 |
| CSS 单体 | `styles.ts` 2269 行 | 找不到样式归属，改群角色会影响设置/下拉框 |

### P1：重复模式没有抽象

重复出现多次的模式：

- `requestId + isDisposed + renderLoading + renderError + disposeViews`
- `#status: Signal<string>` + `saved/dirty/saving/error` 状态拼接
- `#original/#draft` 手写 clone、isDirty、reset、save
- `loadX()` / `saveX()` / `clearXError()` 的缓存和错误信号
- 角色权限页与成员页的“加载 → 列表 → 右侧详情”布局
- 账号页与设置页的“标题 + 关闭按钮 + 内容”头部
- 控件错误状态和 disabled 同步

### P1：状态归属不清晰

例如：

- `UiStore` 管 `panel/groupTab/sidebarOpen`，但弹窗 focus 归还和 Escape 在 `AppShell`。
- `ChatStore` 里既有会话数据，也有群设置/角色/成员缓存。
- `SettingsStore` 只存在内存，和 `ChatStore`/`UiStore` 的持久化策略不一致。
- `GroupPanel` 负责页面生命周期，`GroupSettingsForm`/`GroupRolesEditor` 各自又维护异步加载。

### P2：可测试性依赖组件内部

- 大量测试通过查询 `data-testid` 和模拟点击验证内部 DOM。
- 角色页/成员页的加载、保存、使用中删除逻辑本应可以脱离 UI 单测。
- 搜索的 DOM 搬移让测试很难稳定描述“选项从哪里来、回到哪里去”。

---

## 3. 目标分层

建议改成以下依赖方向，**上层可以依赖下层，下层不能反向依赖上层**：

```text
app/shell
  ├── features/*
  │     ├── ui/composites/*
  │     ├── ui/controls/*
  │     └── stores/*
  ├── ui/controls/*          (只依赖 core components + model)
  ├── ui/composites/*        (只依赖 controls + core)
  ├── stores/*               (只依赖 model + gateway)
  ├── gateway/*              (只依赖 model)
  └── model/*                (纯类型，不依赖 DOM/Signal/gateway)

core components                (Column/Row/Text/Button/Input/...)
core signals/component life    (Signal/Component)
```

### 目标目录

```text
web/src/
├── component.ts
├── signal.ts
├── components/                 # 通用 primitive：Column/Row/Text/Button/Input/...
└── app/
    ├── app.ts                  # 组合根，只组装 store 和 AppShell
    ├── model/                  # 纯领域类型
    │   ├── auth.ts
    │   ├── chat.ts
    │   ├── connection.ts
    │   ├── group.ts
    │   └── ui.ts
    ├── gateway/
    │   ├── chat-gateway.ts
    │   ├── mock/
    │   │   ├── chat-fixtures.ts
    │   │   ├── group-fixtures.ts
    │   │   └── mock-chat-gateway.ts
    │   └── remote/             # 以后真实接后端
    ├── stores/
    │   ├── app-store.ts        # 组合根级 store，可选
    │   ├── auth-store.ts
    │   ├── connection-store.ts
    │   ├── conversation-store.ts
    │   ├── group-store.ts
    │   ├── settings-store.ts
    │   └── ui-store.ts
    ├── ui/
    │   ├── controls/           # Switch/SegmentedControl/Dropdown/SearchField
    │   ├── composites/         # SettingsRow/SettingsSection/AsyncBoundary/ModalShell
    │   ├── feedback/           # EmptyState/LoadingState/ErrorState/Toast
    │   └── layout/             # SplitPane/PageNav/EditorScaffold/Toolbar
    ├── features/
    │   ├── shell/
    │   │   ├── app-shell.ts
    │   │   ├── app-rail.ts
    │   │   ├── module-host.ts
    │   │   └── drawer-backdrop.ts
    │   ├── chat/
    │   │   ├── sidebar.ts
    │   │   ├── conversation-list.ts
    │   │   ├── conversation-item.ts
    │   │   ├── chat-panel.ts
    │   │   ├── chat-header.ts
    │   │   ├── message-list.ts
    │   │   ├── message-item.ts
    │   │   ├── composer.ts
    │   │   └── connection-banner.ts
    │   ├── account/
    │   │   ├── account-modal.ts
    │   │   └── auth-form.ts
    │   ├── settings/
    │   │   ├── settings-modal.ts
    │   │   ├── settings-schema.ts
    │   │   └── settings-search.ts
    │   └── group/
    │       ├── group-modal/
    │       │   ├── group-modal.ts
    │       │   ├── group-nav.ts
    │       │   └── group-header.ts
    │       ├── overview/
    │       ├── settings/
    │       │   ├── group-settings-form.ts
    │       │   └── group-settings-store.ts
    │       ├── roles/
    │       │   ├── group-roles-page.ts
    │       │   ├── role-list.ts
    │       │   ├── role-editor.ts
    │       │   ├── permission-matrix.ts
    │       │   └── role-binding-form.ts
    │       ├── members/
    │       │   ├── group-members-page.ts
    │       │   └── member-row.ts
    │       ├── invites/
    │       │   └── group-invites-page.ts
    │       └── applications/
    │           └── group-applications-page.ts
    └── styles/
        ├── tokens.ts
        ├── base.ts
        ├── layout.ts
        ├── controls.ts
        ├── chat.ts
        ├── settings.ts
        ├── account.ts
        ├── group.ts
        └── index.ts              # 拼接为 APP_STYLES
```

不必一次性全部迁移。建议按第 7 节分阶段做。

---

## 4. 同源复用清单

这里的“同源”指**职责相同、可以抽成同一实现**。不是把所有弹窗合成一个业务弹窗。

### 4.1 高优先级：现在就该抽

| 复用件 | 当前重复位置 | 目标职责 |
|---|---|---|
| `ModalShell` | Account/Settings/Group 三处 `setOpen`、`inert`、`aria-hidden`、遮罩点击、关闭按钮、焦点归还 | 只管弹窗壳，不管内容；三个业务弹窗仍然独立 |
| `DialogHeader` | 三个弹窗的 `head` Row + close button | 标题、副标题、可选 leading（群头像）、关闭按钮 |
| `AsyncBoundary` | group settings/roles/members/invites/applications 的 loading/error/retry | 统一 `idle/loading/ready/error` 和重试按钮 |
| `EditorActions` | group settings/roles 的 status + cancel/save/delete | 统一 dirty/saving/saved/error/disabled |
| `Draft<T>` | group settings 与 roles 的 `#original/#draft` clone、isDirty、reset | 纯状态工具，不依赖 DOM |
| `FormField` / `SettingRow(stacked)` | group settings 输入、role 创建输入 | 统一标签、说明、控件槽、错误 |
| `RoleSelect` | members 和 roles bindings 的 Dropdown 包装 | 角色选项排序、排除规则、标签、空值 |
| `RoleBadge` | role list、member role label、bindings | 角色中文名和样式 |
| `PermissionGrid` | role editor 18 项权限 | 分组、开关、disabled、dirty |
| `RoleListItem` | roles page 左侧角色列表 | 名称、rank、权限数、使用中/锁定状态 |
| `MemberRow` | members page | 头像、名称、角色、角色下拉 |
| `SplitPane` | roles page 左列表 + 右详情 | 两栏独立滚动，左栏不跟随右栏滚动 |
| `PageNav` | group modal 和 settings modal 的左侧页签 | 页签状态、aria、键盘 |
| `ActionMenu` / `MenuButton` | 搜索框旁 `+` 的二级菜单 | 触发器、菜单、选项、图标、关闭 |
| `SearchIndex` | settings search | 配置项索引、关键词、路径，不搬 DOM |

### 4.2 中优先级：下一步抽

| 复用件 | 当前问题 | 目标 |
|---|---|---|
| `Resource<T>` | 每个 load 方法都有缓存 + error Signal + loading 分支 | `Resource` 统一缓存/失效/错误/重试 |
| `ListPage` | invites/applications/members 列表结构相似 | 标题 + 计数 + 列表 + 空态 + 加载/错误 |
| `RoleCapabilities` | Mock 与 UI 都散落角色排除规则 | 纯函数：可分配角色、可删除角色、可修改角色 |
| `GroupSettingsSchema` | GroupSettingsForm 内部手写字段和校验 | 数据驱动字段、校验、权限提示 |
| `SettingsSchema` | SettingsPanel 里 page/item/control 混写 | setting definition + control factory |
| `ConnectionNotice` | ConnectionBanner 与设置连接状态各写一部分 | 共享状态文案映射 |
| `FocusReturn` | AppShell 的 `syncPanel` 手工记录 previous | 通用 focus return token |

### 4.3 不该复用

| 不要合并 | 原因 |
|---|---|
| 群信息弹窗内容与账号/设置弹窗内容 | 业务语义、布局、焦点规模都不同；只共享 `ModalShell` |
| `ChatStore` 与 `GroupStore` | 会话域和群配置域生命周期不同，混用会回到万能 store |
| 群设置表单与角色权限页 | 一个面向基础属性，一个面向 role/permission 矩阵 |
| Mock fixture 与 UI model | Mock 只能生产 model，不把 Mock 的字段硬编码进组件 |
| 搜索索引与设置控件实现 | 搜索索引描述“位置/关键词”，控件负责渲染/绑定 |

---

## 5. 关键抽象草案

以下是建议接口，不是现有 API。

### 5.1 ModalShell

三个弹窗共享壳，但内容仍各自实现：

```ts
export interface ModalShellOptions {
  readonly label: string;
  readonly className: string;
  readonly testId: string;
  readonly closeLabel: string;
}

export class ModalShellComponent extends ColumnComponent {
  open(): void;
  close(): void;
  onClose(listener: () => void): this;
  focusCloseButton(): void;
  get isOpen(): boolean;
}
```

职责：遮罩、dialog 容器、`inert`、`aria-hidden`、Escape 只关闭最上层、关闭后焦点归还。
不负责：账号表单、设置搜索、群角色权限。

### 5.2 AsyncResource

```ts
type AsyncStatus = 'idle' | 'loading' | 'ready' | 'error';

export class Resource<T> {
  readonly state: Signal<AsyncState<T>>;
  load(force?: boolean): Promise<T | null>;
  invalidate(): void;
  set(value: T): void;
}
```

群设置、角色、成员、邀请、申请都可以用它，替代重复的 `#requestId` 和 `*Error` Signal。

### 5.3 Draft

```ts
export class Draft<T> {
  readonly value: Signal<T>;
  readonly dirty: Signal<boolean>;
  reset(): void;
  update(patch: Partial<T>): void;
  commit(saved: T): void;
}
```

`GroupSettingsForm` 和 `GroupRolesEditor` 不再各自写一份 `#original/#draft/isDirty/reset`。

### 5.4 SettingsSchema

当前搜索靠搬 `SettingRow.element`。目标改成：

```ts
interface SettingDefinition {
  readonly id: string;
  readonly page: SettingsPageId;
  readonly label: string;
  readonly description: string;
  readonly keywords: readonly string[];
  readonly renderControl: (scope: SettingScope) => Component;
}
```

- 页面和搜索结果从同一份 definition 生成控件。
- 控件绑定同一个 `SettingsStore` Signal，搜索页和页面页签不会失步。
- 搜索路径直接由 `page.label / item.label` 计算，不依赖 DOM 位置。
- 不再需要 `wrapper.element.appendChild(entry.row.element)` 这种搬 DOM 的做法。

### 5.5 RoleSelect

```ts
export interface RoleSelectOptions {
  readonly roles: GroupRolesSettings;
  readonly value: string;
  readonly mode: 'assignable' | 'memberDefault' | 'visitorDefault' | 'formerOwner';
  readonly label: string;
  readonly onChange: (role: string) => void;
}
```

角色选项规则集中到一个纯函数，MemberRow 和 RoleBindingForm 共用，不再各自过滤 `owner` / `nonMemberRole`。

### 5.6 SplitPane

```ts
const pane = SplitPane({
  left: RoleList(store),
  right: RoleEditor(...),
  leftWidth: 220,
});
```

- 父容器高度固定；
- 左右各自 `overflow-y:auto`；
- 窄屏切换为上下布局；
- 解决现在“左侧角色列表跟右侧详情一起滚”的问题。

### 5.7 ActionMenu

```ts
const menu = MenuButton({
  icon: 'plus',
  label: '新建或加入群聊',
  items: [
    { id: 'join', label: '加入群聊', icon: 'users' },
    { id: 'create', label: '新建群聊', icon: 'plus' },
  ],
});
menu.onSelect((id) => { ... });
```

Dropdown 和 ActionMenu 可以共享浮层定位/外部点击逻辑，但触发器不同：Dropdown 是选择值，ActionMenu 是执行动作。

---

## 6. CSS 整理

当前 `styles.ts` 的问题：

- 2269 行，主题变量、布局、控件、群、设置全部混在一起。
- selector 命名有 `xw-group-*`、`xw-settings-*`、`xw-member-*`、`xw-role-*`，但归属文件不存在。
- 很难判断改一个角色样式会影响哪些页面。

建议拆成 TS 字符串模块并拼接：

```ts
// styles/index.ts
export const APP_STYLES = [
  TOKENS,
  BASE,
  LAYOUT,
  CONTROLS,
  CHAT_STYLES,
  SETTINGS_STYLES,
  ACCOUNT_STYLES,
  GROUP_STYLES,
].join('\n');
```

约束：

- `tokens.ts` 只放 CSS 变量和重置。
- `controls.ts` 只放 Switch/Segmented/Dropdown/SearchField/SettingRow。
- 每个 feature 只放自己的布局和局部状态样式。
- 新样式默认归属 feature，不再往根 `styles.ts` 追加。
- 禁止跨 feature 复用具体 DOM 结构 selector；需要跨 feature 的用 `ui/` 组件 + 语义 class。

---

## 7. 分阶段重构计划

### Phase 0：基线与保护

- 锁定当前 58 个测试。
- 给三个弹窗补统一的焦点/Escape 回归测试。
- 给角色页补“左右独立滚动”回归测试。
- 把本文档加入 README 链接。

完成标准：不改运行行为，测试基线不降。

### Phase 1：抽共享壳与反馈（低风险）

1. `ModalShell` + `DialogHeader`。
2. `AsyncBoundary` + `EditorActions`。
3. `FormField` / `SettingRow(stacked)` 统一。
4. 迁移 AccountPanel、SettingsPanel、GroupPanel 的壳部分。
5. 迁移 group settings/roles/members 的 loading/error/footer。

完成标准：三个弹窗行为不变；代码量下降；无重复 `inert/aria-hidden` 实现。

### Phase 2：拆 Store

按领域拆：

```text
AuthStore        auth/login/register/logout
ConnectionStore  connection/reconnect
ChatStore        conversations/messages/send/read
GroupStore       active group summary/settings/roles/members/invites/apps
SettingsStore    preferences
UiStore          module/panel/groupTab/sidebar/modal stack
```

- `ChatStore` 只保留会话和消息。
- `GroupStore` 以 `groupId` 为 key 管理资源。
- 每个 Resource 暴露 `state`，不暴露零散 `*Error` Signal。
- 跨 store 只允许通过只读 getter/Signal，不允许互相 set 对方状态。

完成标准：`store.ts` 从 905 行降到大约 300 行以内；群功能可以在不 import ChatStore 的情况下单测。

### Phase 3：拆群功能文件

- `group-roles-editor.ts` 拆成 `role-list`、`role-editor`、`permission-matrix`、`role-binding-form`、`role-create-form`。
- `group-settings-form.ts` 拆成 schema、field 渲染、保存动作。
- `group-members-editor.ts` 拆成 page + member row + role select。
- invites/applications 使用统一 `ListPage`。

完成标准：单文件不超过约 300 行；角色页可单独测试“新建/删除/使用中禁止删除/默认绑定”。

### Phase 4：设置搜索去 DOM 化

- 引入 `SettingsSchema`。
- 搜索从 schema 生成结果和控件。
- 删除 `restoreSettingRows()` 和 `appendChild(entry.row.element)`。
- 搜索结果仍显示真实控件和路径。

完成标准：设置搜索不依赖 DOM 搬移；新增设置只需加一个 definition。

### Phase 5：CSS 拆分

- 按第 6 节拆分。
- 删除废弃 selector。
- 为群/设置/账号建立样式归属表。

完成标准：`styles/index.ts` 只负责拼接；单文件不超过约 300 行。

### Phase 6：收尾

- 删除 `components/index.ts` 的巨型聚合导出，改成 `ui/index.ts`、`features/group/index.ts` 等分层导出。
- 更新 README、架构文档、测试说明。
- 检查未使用的 Mock/类型/样式。

---

## 8. 文件迁移映射

| 当前 | 目标 |
|---|---|
| `components/settings-controls.ts` | `ui/composites/setting-row.ts` |
| `components/switch.ts` | `ui/controls/switch.ts` |
| `components/segmented-control.ts` | `ui/controls/segmented-control.ts` |
| `components/dropdown.ts` | `ui/controls/dropdown.ts` |
| `components/search-field.ts` | `ui/controls/search-field.ts` |
| `components/empty-state.ts` | `ui/feedback/empty-state.ts` |
| `components/app-shell.ts` | `features/shell/app-shell.ts` |
| `components/app-rail.ts` | `features/shell/app-rail.ts` |
| `components/module-host.ts` | `features/shell/module-host.ts` |
| `components/sidebar.ts` 等 | `features/chat/*` |
| `components/account-panel.ts` | `features/account/account-modal.ts` + `auth-form.ts` |
| `components/settings-panel.ts` | `features/settings/settings-modal.ts` + `settings-schema.ts` |
| `components/group-panel.ts` | `features/group/group-modal/group-modal.ts` |
| `components/group-settings-form.ts` | `features/group/settings/group-settings-form.ts` |
| `components/group-roles-editor.ts` | `features/group/roles/*` |
| `components/group-members-editor.ts` | `features/group/members/*` |
| `components/group-invites-editor.ts` | `features/group/invites/*` |
| `components/group-applications-editor.ts` | `features/group/applications/*` |
| `store.ts` | `stores/*` |
| `gateway/mock-chat-gateway.ts` | `gateway/mock/*` |
| `styles.ts` | `styles/*` |

---

## 9. 验收标准

重构不是“看起来更整齐”，必须满足：

1. 现有 58 个测试继续通过。
2. 三个弹窗的焦点归还、`inert`、Escape 行为不变。
3. 角色页左右栏独立滚动。
4. 设置搜索仍直接显示控件和路径，不跳转。
5. 角色新建/删除/默认绑定/成员角色分配行为不变。
6. 游客只读行为不变。
7. 单文件行数目标：
   - 业务 store < 300 行；
   - group roles 子模块 < 300 行；
   - settings panel < 300 行；
   - styles 各模块 < 300 行。
8. 新增一个设置项只需改 schema + control，不需要改搜索/翻页逻辑。
9. 删除一个角色时，UI 和 Mock 都统一走同一个 `canDeleteRole` 纯函数。

---

## 10. 风险

| 风险 | 处理 |
|---|---|
| 抽 ModalShell 影响焦点/Escape | 先补回归测试，再迁移一个弹窗，最后迁移其余 |
| 拆 Store 导致组件大量改 import | 先提供 facade/getter，再逐步迁移；不要一次性删 ChatStore |
| 搜索去 DOM 化后控件失步 | 控件绑定同一 Signal；测试“页面修改后搜索结果同步，反之亦然” |
| Dropdown 浮层/滚动/焦点 | 已独立组件，继续补 open/close 动画和焦点回归 |
| 角色页左右滚动 | 用 `SplitPane` 固定高度，左右各自 overflow |
| CSS 拆分后遗漏样式 | 先拆 tokens/controls/features，逐页截图/交互回归 |
| Mock 继续膨胀 | 拆 fixtures；Mock 只负责场景，不参与组件接口设计 |

---

## 11. 当前尚未完成的需求

这次提交之后仍未完成：

- 搜索框旁 `+` 改为二级菜单（加入群聊 / 新建群聊）。
- Dropdown 打开/关闭动画。
- 角色权限页左右两栏独立滚动。
- 本文档中的 Phase 1 以后重构尚未执行。
- 群信息弹窗仍使用统一的滚动 body，尚未切到 `SplitPane`。
- 邀请/申请只有示例列表，没有创建邀请/审批操作。

这些应该作为下一轮独立提交，不要继续堆在当前提交里。

---

## 12. 建议的提交拆分

```text
refactor(web): 抽出 ModalShell 与 DialogHeader
refactor(web): 抽出 AsyncBoundary 与 EditorActions
refactor(web): 拆分群角色页为列表/编辑器/权限矩阵
refactor(web): 拆分 ChatStore 与 GroupStore
refactor(web): 设置搜索改为 schema 驱动
refactor(web): 拆分 styles 模块
feat(web): 搜索框加二级操作菜单
fix(web): 补 Dropdown 开关动画
fix(web): 角色页左右独立滚动
```

一次重构只做一个 Phase，不要同时改 store、DOM 结构和 CSS。
