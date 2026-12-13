# XWechat Web

`web/` 是从零重写的 TypeScript Web 客户端。当前包含两层内容：

1. 一个不依赖前端框架的最小声明式元件层（`Component` / `Column` / `Row` / `Text` / `Button` / `Input` / `Signal`）。
2. 基于这套元件搭出的 XWechat 第一版界面壳：深色主题、会话栏、聊天区、空状态、输入发送、设置浮层和窄屏抽屉。

第一版不连接 Gateway，全部数据来自 [`src/app/mock.ts`](src/app/mock.ts)；界面与数据之间通过 [`src/app/store.ts`](src/app/store.ts) 的 Signal store 隔开，后续可以替换成真实快照和推送，不需要改元件层。

旧 Web 客户端没有恢复。所有改动都在 `web/` 内，不依赖也不修改根项目的 `src/`。

## 当前界面

```text
┌──────────────────────────────────────────────────────────────┐
│ ☰  [chat] XWechat  ● 本地预览          [gear]  [+ 新建群]     │  topbar
├──────────────────────────────────────────────────────────────┤
│ ┌──────────────────────┬───────────────────────────────────┐ │
│ │ 会话          5       │  [XW] XWechat 设计群   6 位成员  │ │
│ │ [search 搜索会话]     │  本地预览 · 消息不会同步          │ │
│ │ ┌──────────────────┐ │ ───────────────────────────────── │ │
│ │ │ XW 设计群  10:24 │ │             今天                  │ │
│ │ │    收到，晚点… ② │ │  [林] 林一                        │ │
│ │ └──────────────────┘ │       新的界面壳我看了…            │ │
│ │   Web 重写小组       │                    我：好，我今…  │ │
│ │   周末爬山（空会话） │  ───────────────────────────────── │ │
│ │   …                  │  [输入消息，Enter 发送]  [发送]    │ │
│ │ 本地预览 · 仅内存     │                                   │ │
│ └──────────────────────┴───────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

- 顶部栏：品牌标记、`XWechat`、连接状态点、设置按钮、白色「新建群」主按钮。
- 左侧会话栏：搜索、mock 会话列表、最近消息预览、未读数、当前会话高亮。
- 中间聊天区：群名/成员数、消息气泡、空状态、底部输入框和发送按钮。
- 设置浮层：只读地展示连接状态、数据源和版本，明确提示尚未接入 Gateway。
- 第一版没有右侧群信息面板，保持内容区简洁。

默认打开「XWechat 设计群」，可以看到 mock 消息；点「周末爬山」或「新建群」可以看到居中空状态。空状态里的「发送第一条消息」会把焦点移到输入框。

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
│   ├── components/             # Column / Row / Text / Button / Input
│   ├── app/
│   │   ├── app.ts              # 应用壳、布局、交互与动态列表渲染
│   │   ├── store.ts            # ChatStore：Signal 状态 + 会话动作
│   │   ├── mock.ts             # 会话/消息类型与本地 mock 数据
│   │   ├── styles.ts           # CSS 变量主题 + 全部界面样式（运行时注入）
│   │   └── icons.ts            # 内联线性 SVG 图标
│   └── main.ts                 # 入口：注入样式并挂载 #app
└── test/
    ├── dom.ts                  # happy-dom 测试环境
    ├── app.test.ts             # 界面壳挂载与交互测试
    ├── component.test.ts       # 容器、链式修饰符、生命周期
    ├── controls.test.ts        # Button / Input / Text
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
| 背景 | `--xw-bg: #09090b`、`--xw-titlebar: #0f0f11`、`--xw-panel: #141416` | 页面、顶栏、内容面板 |
| 文本 | `--xw-text`、`--xw-text-muted`、`--xw-text-faint` | 主文本、弱化说明、时间戳 |
| 边框 | `--xw-border`、`--xw-border-strong` | 极淡的 1px 边框 |
| 交互 | `--xw-hover`、`--xw-active`、`--xw-primary` | hover、当前会话、白色主按钮 |
| 状态 | `--xw-success`、`--xw-warning`、`--xw-danger` | 连接状态点，只在状态点使用 |
| 形状 | `--xw-radius-lg`、`--xw-radius-md`、`--xw-radius-sm` | 面板、控件、小圆角 |

- 主色只有白色，状态点之外没有强调色；不使用渐变或彩色阴影。
- 内容面板使用大圆角 `18px`、`1px` 极淡边框和接近黑色的分层底色。
- 空状态、时间戳、预览文本全部使用低对比度灰，保持留白。
- 字号、数字输入和按钮都继承全局字体栈（Inter / 系统字体 / 中文回退）。

响应式断点：

- `860px` 以下：会话栏变成内容面板内的抽屉，顶部出现菜单按钮；聊天区占满宽度。
- `560px` 以下：隐藏状态文字和成员数胶囊，缩小边距，输入区继续保留。
- 支持 `prefers-reduced-motion`，会关闭过渡动画。

## 数据与状态

### `ChatStore`

[`src/app/store.ts`](src/app/store.ts) 维护四个 Signal：

```ts
readonly conversations: Signal<readonly Conversation[]>;
readonly activeId: Signal<string>;
readonly query: Signal<string>;
readonly connection: Signal<ConnectionPhase>;
```

动作方法：

- `select(id)`：切换当前会话。
- `setQuery(query)`：搜索会话名和全部消息文本。
- `sendMessage(text)`：向当前会话追加一条本地消息，更新侧栏预览/时间，并清空未读。空文本返回 `null`。
- `createGroup()`：创建一个空群聊，插入列表顶部并存为当前会话。
- `setConnection(phase)`：预留给后续 Gateway 状态推送；第一版初始为 `local`。

`activeConversation` 和 `visibleConversations` 是派生 getter，始终从 Signal 读取，因此被 `Text(() => ...)` 读取时会自动成为响应依赖。

### Mock 数据

[`src/app/mock.ts`](src/app/mock.ts) 只包含纯数据：

- `Conversation`：id、群名、头像短文本、成员数、时间、未读数、消息数组。
- `ChatMessage`：id、作者、头像短文本、正文、时间、是否本人发送。
- `createInitialConversations()`：每次返回全新的 5 个会话，包含有消息的群和空会话。
- `createGroupConversation()` / `createOutgoingMessage()`：新建群和发送消息的工厂。

### 之后的 Gateway 接入点

视图只依赖 `ChatStore` 的 Signal 和动作方法，接真实数据时可以：

1. 用 Gateway 的会话快照替换 `new ChatStore()` 的默认种子；
2. 在连接状态事件里调用 `setConnection()`；
3. 把 `sendMessage()` 改为先写服务端/队列，收到消息推送后再更新 `conversations`；
4. 在 `renderConversationList()` 和 `renderMessages()` 的当前位置替换为增量更新，不需要改顶栏/输入区等静态结构。

## 元件层

### 链式 Builder

`Column`、`Row`、`Text`、`Button`、`Input` 都是工厂函数。容器接收一个同步执行的 children 回调，回调内创建的元件会按声明顺序自动追加到父容器：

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

界面代码还使用了两个应用层约定：

- 工厂在 builder 回调外创建时不会自动注册，可以手动 `mount(container)`；动态消息/会话列表正是这样重建的。
- 需要 CSS 类时，在元件创建后用 `element.classList.add(...)` 添加；所有样式都在 `styles.ts` 中，不在业务组件里散落颜色值。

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

界面中的聊天标题、成员数、连接状态和会话计数都使用了这种函数内容绑定；消息列表和搜索后的会话列表则在订阅回调里重建小块组件。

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

### Text / Button / Input

```ts
const title = Text('标题').fontSize(32).fontWeight(FontWeight.Bold);
title.text('新的标题');

Button('保存').onClick(() => {
  save();
});

const input = Input({
  placeholder: '请输入名字',
  value: 'Ada',
}).onInput(() => {
  console.log(input.value);
});

input.value = 'Grace';
input.inputElement; // HTMLInputElement
```

- `Text(content)`：内容为字符串、数字，或返回字符串/数字的函数，默认渲染为 `span`。
- `.text(content)`：更新内容并返回 `this`；函数内容会重新建立 Signal 依赖。
- `Button(label)`：生成 `button[type=button]`；`.onClick(handler)` 重复调用会替换上一个回调。
- `Input(options | placeholder)`：支持 `placeholder`、`value`、`type`；`.onInput()` / `.onChange()` 重复调用会替换同类回调。
- `.value` 读写输入值；`.inputElement` / `.buttonElement` 返回收窄后的原生元素。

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

界面壳中，根节点上的文档级点击/Escape 监听通过 `root.listen(document, ...)` 注册，随根元件生命周期清理；`AppHandle.dispose()` 还会额外清理动态会话/消息组件和 store 订阅。

## 测试

测试使用 happy-dom 提供 `document` / `HTMLElement` / 原生控件构造器。

[`test/app.test.ts`](test/app.test.ts) 覆盖第一版界面壳：

- 应用可挂载，顶栏、品牌、状态点、会话栏、聊天区、消息区、输入区都存在；
- 默认会话高亮、消息气泡渲染；
- 点击会话切换标题、高亮和消息，空会话显示居中空状态，CTA 聚焦输入框；
- 搜索按会话名和消息正文过滤，并显示“没有匹配的会话”；
- 发送按钮和 Enter 都能追加消息、清空输入框并更新侧栏预览；
- 新建群新增空会话、进入空状态，发送首条消息后离开空状态；
- 设置浮层、窄屏抽屉的打开/关闭、Escape 和 `aria-expanded` 状态；
- `dispose()` 清空动态列表和根节点。

原有元件层测试：

- [`test/component.test.ts`](test/component.test.ts)：Column/Row 子节点顺序、省略 options 的回调、链式修饰符、重复 mount/unmount、子元件挂载状态、on/listen 生命周期、dispose。
- [`test/controls.test.ts`](test/controls.test.ts)：Button/Input/Text 的元素类型、链式事件、卸载后监听失效、Input 值读写、onClick 替换。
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

## 与根项目的关系

`web/` 目前是独立的小项目，有自己的 `package.json` 和依赖，不是根项目的 npm workspace；根目录的 `build`/`typecheck`/`lint`/`test` 不会自动包含它。本目录的改动没有触及 `src/kernel`、`src/gateway`、`src/stores`。

`dist/` 和 `node_modules/` 已被根目录 `.gitignore` 覆盖，不进入版本库。

## 已知限制与下一步

- 仅使用本地 mock，不连接 Gateway，也没有持久化；刷新页面会恢复初始数据。
- 没有实现右侧群信息面板、真实成员管理、消息分页和文件/图片消息。
- 设置浮层只展示状态，不修改任何配置。
- 窄屏抽屉用 CSS 断点 + 根节点 class 控制，不监听窗口 resize 做复杂布局。
- 下一步优先补 Gateway 适配层、真实连接状态推送、错误/重试状态，以及消息列表的增量更新。
