# XWechat Web

无前端框架的 XWechat Web 客户端。使用原生 DOM、TypeScript 和 esbuild，构建为单文件 IIFE。

这次是一次 **全量重写**：旧的 app 组件、store、gateway 和中央 `styles.ts` 已删除，核心元件也重新实现。

## 快速开始

```bash
cd web
npm install
npm run typecheck
npm test
npm run build
npm start
```

开发：

```bash
npm run dev
```

## Hello World（给你自己写）

已经准备了一个独立的最小入口，不会影响主应用：

- 你要改的文件：`web/src/hello/hello.ts`
- 入口：`web/src/hello/main.ts`
- 页面：`http://localhost:5173/hello.html`
- 构建产物：`dist/hello.js`

运行：

```bash
cd web
npm run build
npm start
```

然后打开：

```text
http://localhost:5173/hello.html
```

`hello.ts` 里只有：

- 一个 `Column`
- 一个 `Text`
- 一个 `Button`
- 一个 `Signal` 计数

改这个文件保存后重新 `npm run build` 即可。

## 导入规则

跨目录不再写 `../`，统一用 `@/`：

```ts
// 好
import { Column } from '@/core/index.js';
import { ChatStore } from '@/app/stores/chat.js';

// 不要
import { ChatStore } from '../../stores/chat.js';
```

同目录内继续用 `./`：

```ts
import { Avatar } from './avatar.js';
```

规则：

- 同一目录：`./xxx.js`
- 跨目录：`@/xxx/xxx.js`（`@` 指向 `web/src`）
- 不再使用 `../`
- 改 import 时，`tsconfig.json` 的 `paths` 和 `scripts/build.mjs` 的 alias 已经配好

## 新架构

```text
web/src/
├── core/                     # 原生元件层
│   ├── component.ts          # 生命周期、子元件、事件、链式修饰
│   ├── signal.ts             # Signal + 依赖收集
│   ├── style.ts              # 元件级样式注册/去重注入
│   └── components/           # Column/Row/Text/Button/Input/TextArea
├── ui/
│   └── theme.ts              # 只放 tokens/reset，不放业务样式
├── app/
│   ├── model/                # 纯领域类型
│   ├── gateway/              # ChatGateway + 内存适配器
│   ├── stores/               # Session/Chat/Group/Settings/Ui
│   ├── ui/                   # 控件与组合件
│   ├── features/
│   │   ├── shell/            # AppShell、导航、模块宿主
│   │   ├── chat/             # 会话、消息、输入框、加入群聊
│   │   ├── account/          # 账号弹窗
│   │   ├── settings/         # 设置弹窗、分页、搜索
│   │   └── group/            # 群信息：概览/成员/邀请/申请/角色/设置
│   ├── controller.ts         # 组合根
│   └── app.ts                # createApp
├── hello/
│   ├── hello.ts              # Hello World 示例，给你自己改
│   └── main.ts               # Hello World 入口
└── main.ts                   # 安装主题/样式并挂载
```

### 样式：跟元件走，不放在一个文件里

全局只剩：

- 颜色、字体、圆角、阴影、动效时长等 tokens
- `body`、滚动条、`prefers-reduced-motion` 等 base

其他样式都由元件自己在模块里声明：

```ts
registerStyle('button', `
  .xw-button { ... }
  .xw-button:hover { ... }
`);

this.className('xw-button');
```

特点：

- 样式按 key 只注入一次；
- class 名带元件前缀，避免跨元件污染；
- 每个元件可以自由使用 `:hover`、`:focus-visible`、媒体查询、`@keyframes`；
- 不再存在一个 2000 行的 `styles.ts`；
- 不在父组件里用后代选择器改子组件，而是通过元件组合和 variants 表达。

### 统一弹窗

`ModalFrame` 是唯一弹窗壳：

- 遮罩、`aria-modal`、`inert`、外部点击关闭、焦点归还
- `md / lg / xl` 尺寸
- 打开和关闭动画：透明度 + 位移 + scale
- 移动端自动铺满

账号、设置、群信息仍然是三个独立业务弹窗，只共享壳和 `DialogHeader` 等 primitive，不共享业务状态。

### Store 拆分

| Store | 职责 |
|---|---|
| `SessionStore` | 认证、连接、可写判断 |
| `ChatStore` | 会话、消息、发送、建群 |
| `GroupStore` | 群设置、角色、成员、邀请、申请 |
| `SettingsStore` | 客户端偏好 |
| `UiStore` | 模块、弹层、群页签、抽屉 |

`AppController` 只负责组装和启动，不承载业务状态。

### 群角色页

角色页现在是左右独立滚动：

```text
角色列表（独立 overflow-y）
权限 / 等级 / 默认绑定（独立 overflow-y）
```

不再跟随群信息弹窗的 body 一起滚动。

## 当前功能

- 会话列表、搜索、未读标记
- 消息列表、发送、失败状态、连接横幅
- 登录/注册/游客模式
- 设置分页 + 搜索直达真实控件
- 群信息弹窗：概览、成员、邀请、申请、角色权限、群设置
- 角色：rank、18 项权限、默认角色绑定、新建/删除
- 成员角色下拉分配
- 搜索框旁 `+` 二级菜单：加入群聊 / 新建群聊
- 邀请和申请示例数据
- 自定义下拉框、分段控件、开关、搜索框
- 统一弹窗打开/关闭动画

## 测试

```text
npm test
```

当前 8 个集成测试，覆盖：

- 会话加载/切换/发送
- `+` 菜单建群
- 加入群聊邀请码校验
- 设置搜索直达控件
- 群角色/成员/邀请/申请
- 角色权限保存、新建、删除
- 自定义下拉框
- Hello World 挂载与点击

测试使用 happy-dom 提供 DOM。

## 构建

```text
npm run build
dist/main.js
```

构建为单文件 IIFE，不引入前端框架。

## 当前限制

- 没有接真实后端，数据和状态来自内存 gateway。
- 加入群聊只提交 UI 状态，没有真实审批接口。
- 角色权限还没有完整的 owner/admin 子集限制。
- 设置只保存在内存。
- 群设置中的群号校验为前端基础校验；最终规则以后端为准。
- 暂时只有深色主题。

## 与根项目的关系

- 只修改 `web/`。
- 不修改根目录 `src/`。
- 不改根项目构建。
- 根目录是 Go 后端；Web 通过未来的 gateway 实现对接。

## 重构文档

重构前的分析和目标架构见 [`docs/REFACTOR.md`](docs/REFACTOR.md)。
