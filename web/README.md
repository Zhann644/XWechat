# XWechat Web

`web/` 是从零重写的最小 TypeScript 声明式 DOM 元件层。当前不依赖前端框架，使用 esbuild 打成单个 IIFE 文件。

旧 Web 客户端没有恢复；这里是一份全新的最小实现。

## 技术栈

- TypeScript 源码，esbuild 打包成单个浏览器 IIFE（非 ESM）
- 原生 DOM API（`lib: ["ES2022", "DOM", "DOM.Iterable"]`）
- Node.js 内置测试运行器 + [happy-dom](https://github.com/capricorn86/happy-dom)（仅测试环境）
- Node.js 内置 HTTP 静态服务器（`scripts/serve.mjs`，无运行时依赖）

开发依赖：`typescript`、`esbuild`、`tsx`、`happy-dom`、`@types/node`；构建产物没有运行时依赖。

## 目录结构

```text
web/
├── index.html              # 页面壳，加载 dist/main.js
├── package.json            # 独立脚本与开发依赖
├── package-lock.json       # npm install 生成的锁定文件
├── tsconfig.json           # typecheck（含测试）
├── scripts/
│   ├── build.mjs           # esbuild 单文件 IIFE 打包
│   └── serve.mjs           # 无依赖静态服务器
├── src/
│   ├── component.ts        # 核心：声明式 Component 与监听器生命周期
│   ├── components/
│   │   ├── button.ts       # Button
│   │   ├── input.ts        # Input
│   │   └── text.ts         # Text
│   └── main.ts             # 入口：组合 Text / Input / Button
└── test/
    ├── dom.ts              # happy-dom 测试环境
    ├── component.test.ts   # Component 描述、挂载、监听器清理
    └── controls.test.ts    # Button / Input / Text 控件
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

`npm start` 只负责提供已经构建好的文件，因此第一次运行前需要先执行 `npm run build`（或直接使用 `npm run dev`）。端口可以通过 `PORT` 覆盖：

```bash
PORT=8080 npm start
```

页面入口是 `index.html`，通过普通 `<script src="./dist/main.js"></script>` 加载单文件产物，不需要浏览器 ESM 支持。

## 声明式 Component

核心实现在 [`src/component.ts`](src/component.ts)。元件不再在子类里手写 `document.createElement`，而是通过 `ComponentOptions` 描述：

```ts
const card = new Component({
  tag: 'article',
  attributes: { class: 'card', 'data-kind': 'demo' },
  props: { tabIndex: -1 },
  children: [
    new Component({ tag: 'h2', children: '标题' }),
    '正文',
    new Component({ tag: 'button', children: '保存' }),
  ],
  events: {
    click: () => console.log('card clicked'),
  },
});

card.mount(document.querySelector('#app')!);
```

### ComponentOptions

| 字段         | 类型                                          | 说明                                                                  |
| ------------ | --------------------------------------------- | --------------------------------------------------------------------- |
| `tag`        | `string`                                      | 标签名，默认 `div`。                                                  |
| `attributes` | `Record<string, AttributeValue>`              | HTML 属性；`false`/`null`/`undefined` 跳过，`true` 写成无值属性。     |
| `props`      | `Record<string, unknown>`                     | 直接写到元素对象上的 property，例如 `value`、`checked`、`className`。 |
| `children`   | `ComponentChild \| readonly ComponentChild[]` | 子节点，按声明顺序 append。                                           |
| `events`     | `Record<string, (event: Event) => void>`      | 根元素事件，由元件统一绑定/解绑。                                     |

`ComponentChild` 可以是 `Component`、原生 `Node`、`string`、`number`、`null`、`undefined` 或 `false`。空值会被忽略。声明为子节点的 `Component` 由父元件统一管理，不要单独对它调用 `mount()`/`unmount()`，也不要把它挂到别处。

### API

```ts
export type MountTarget = HTMLElement | DocumentFragment;

export type AttributeValue = string | number | boolean | null | undefined;

export type ComponentChild =
  Component | Node | string | number | null | undefined | false;

export interface ComponentOptions {
  tag?: string;
  attributes?: Record<string, AttributeValue>;
  props?: Record<string, unknown>;
  children?: ComponentChild | readonly ComponentChild[];
  events?: Record<string, (event: Event) => void>;
}

export class Component {
  constructor(options?: ComponentOptions);

  createElement(): HTMLElement;
  get element(): HTMLElement;

  get isMounted(): boolean;
  get isDisposed(): boolean;
  get parent(): MountTarget | null;

  on<K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): () => void;

  listen(
    target: EventTarget,
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions | boolean,
  ): () => void;

  mount(parent?: MountTarget): this;
  unmount(): this;
  dispose(): void;
}
```

| 成员                           | 行为                                                                |
| ------------------------------ | ------------------------------------------------------------------- |
| `createElement()` / `element`  | 首次按声明描述构建并缓存根元素，后续返回同一个 `HTMLElement`。      |
| `mount(parent?)`               | 挂到 `parent`（默认 `document.body`），绑定监听并激活声明式子元件。 |
| `unmount()`                    | 解绑监听、停用子元件、移除根元素；幂等，可再次 `mount()`。          |
| `dispose()`                    | 永久清理监听、递归 dispose 子元件、移除并释放元素；之后不可再使用。 |
| `on(type, listener, options?)` | 给根元素注册监听，返回取消函数。                                    |
| `listen(target, type, ...)`    | 给任意 `EventTarget` 注册监听，返回取消函数。                       |
| `isMounted` / `parent`         | 当前挂载状态和父节点；未挂载时 `parent === null`。                  |

## 监听器生命周期

事件监听不再直接散落在 DOM 上，由 `Component` 统一记录和清理：

- `mount()` 绑定所有待绑定监听，`unmount()` 全部解绑。
- 重复 `mount()` 同一个父节点不会重复绑定，也不会重复插入节点。
- `unmount()` 后再次 `mount()` 会重新绑定，且每个监听只绑定一次。
- `on()` / `listen()` 返回的 unsubscribe 可以手动取消，取消后重新挂载也不会恢复。
- `dispose()` 是终止状态：监听、子元件、根元素全部清理，之后 `mount()`/`createElement()`/`on()`/`listen()` 抛错。
- 声明式子元件随父元件一起挂载/卸载，不会在父元件卸载后继续响应事件。
- `options` 会透传给 `addEventListener`；`{ once: true }` 也只触发一次，重新挂载后才会重新生效。

```ts
const save = new Component({ tag: 'button', children: '保存' });

const off = save.on('click', () => console.log('save'));
save.listen(window, 'resize', () => console.log('resize'));

save.mount(document.body); // 绑定
save.unmount(); // 全部解绑，不会继续触发

save.mount(document.body); // 只重新绑定一次
off(); // 永久取消 click 监听
```

## 基础控件

### Button

```ts
new Button({
  label: '保存', // ComponentChild，默认空字符串
  type: 'button', // 'button' | 'submit' | 'reset'
  disabled: false,
  className: 'primary',
  onClick: (event) => console.log(event),
  attributes: { 'data-action': 'save' },
});
```

- `label` 可以是字符串、数字、原生节点或 `Component`。
- `onClick` 是声明式 `click` 监听，挂载/卸载时自动绑定/解绑。
- `buttonElement` 返回收窄后的 `HTMLButtonElement`。

### Input

```ts
const input = new Input({
  value: '初始值',
  placeholder: '请输入',
  type: 'text',
  name: 'nickname',
  onInput: (event) => console.log(event.target),
  onChange: (event) => console.log(event.target),
  className: 'field',
});

input.value; // 读取
input.value = '新值'; // 写入
```

- `value` 通过 property 写入，避免只设置 HTML attribute 不更新当前值。
- `onInput` / `onChange` 只在挂载期间触发。
- `inputElement` 返回收窄后的 `HTMLInputElement`。

### Text

```ts
new Text('Hello'); // 默认 span
new Text({ tag: 'h2', text: '标题', className: 'title' });

const label = new Text({ text: '初始文本' });
label.text; // 读取
label.text = '更新后的文本'; // 写入
```

## 示例页面

[`src/main.ts`](src/main.ts) 组合了三个控件：

```ts
const message = new Text({ tag: 'p', text: '输入名字后点击按钮。' });
const input = new Input({ placeholder: '输入名字' });
const button = new Button({
  label: '打招呼',
  onClick: () => {
    message.text = `你好，${input.value.trim() || '匿名'}！`;
  },
});

const page = new Component({
  tag: 'section',
  attributes: { class: 'demo-card' },
  children: [
    new Text({ tag: 'h1', text: 'XWechat Web 元件示例' }),
    input,
    button,
    message,
  ],
});

page.mount(document.querySelector('#app')!);
```

入口中没有手写 `document.createElement`，控件结构、事件和文案更新都通过声明式 API 完成。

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

## 测试

测试使用 happy-dom 提供 `document` / `HTMLElement` / 原生控件构造器：

- `test/component.test.ts`：声明式标签/属性/子节点、挂载/卸载/重挂载、重复挂载、`on()`/`listen()` 清理、声明式子元件、`dispose()`
- `test/controls.test.ts`：Button/Input/Text 生成的元素类型、事件触发、卸载后监听失效、重复挂载不重复绑定、组合控件

```bash
cd web
npm test
```

## 与根项目的关系

`web/` 目前是独立的小项目，有自己的 `package.json` 和依赖，不是根项目的 npm workspace；根目录的 `build`/`typecheck`/`lint`/`test` 不会自动包含它。本目录的改动没有触及 `src/kernel`、`src/gateway`、`src/stores`。

`dist/` 和 `node_modules/` 已被根目录 `.gitignore` 覆盖，不进入版本库。
