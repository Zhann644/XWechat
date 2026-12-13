# XWechat Web

`web/` 是从零重写的最小 TypeScript Web 项目。当前不依赖前端框架，使用 esbuild 打成单个 IIFE 文件。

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
│   ├── build.mjs           # esbuild 单文件打包
│   └── serve.mjs           # 无依赖静态服务器
├── src/
│   ├── component.ts        # 核心：Component 元件基类
│   ├── components/
│   │   └── hello.ts        # 示例元件 HelloComponent
│   └── main.ts             # 入口：把 HelloComponent 挂到 #app
└── test/
    └── component.test.ts   # happy-dom 下的生成/挂载/卸载断言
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

## Component API

核心实现在 [`src/component.ts`](src/component.ts)：

```ts
export type MountTarget = HTMLElement | DocumentFragment;

export abstract class Component {
  protected abstract render(): HTMLElement;

  createElement(): HTMLElement;
  get element(): HTMLElement;

  get isMounted(): boolean;
  get parent(): MountTarget | null;

  mount(parent?: MountTarget): this;
  unmount(): this;
}
```

### 子类约定

- 实现 `protected render(): HTMLElement`，在方法内创建并返回元件的根元素。
- `render()` 只会在首次需要根元素时调用一次，除非自己清空内部状态；同一个实例始终复用同一个根元素。
- 事件监听、子节点等都由 `render()` 自己负责。

### 方法语义

| 成员                   | 行为                                                                         |
| ---------------------- | ---------------------------------------------------------------------------- |
| `createElement()`      | 按需调用 `render()` 并缓存结果；之后返回同一个 `HTMLElement`。               |
| `element`              | `createElement()` 的只读快捷方式。                                           |
| `mount(parent?)`       | 未挂载时把根元素 `append` 到 `parent`（默认 `document.body`）并返回 `this`。 |
| `isMounted` / `parent` | 当前挂载状态和父节点；未挂载时 `parent === null`。                           |
| `unmount()`            | 从当前父节点移除根元素、清空挂载状态并返回 `this`。                          |

挂载/卸载语义：

- **同父节点重复挂载是幂等的**：第二次 `mount(parent)` 不会插入第二个节点。
- **已挂载到其他父节点时拒绝挂载**：会抛出错误，必须先 `unmount()`，避免同一个元素被意外重复插入。
- **`unmount()` 是幂等的**：未挂载时调用是 no-op；卸载不会销毁根元素或重置组件状态，之后可以再次 `mount()`（包括挂到其他父节点）。
- **默认挂载点**：`mount()` 不传参数时使用 `document.body`，因此需要页面已有 `document.body`（本项目的脚本在 body 末尾加载）。
- **DocumentFragment 也可作为父节点**：适合先离屏构建，再整体插入页面。

### 示例

```ts
import { Component } from './component.js';

class Greeting extends Component {
  protected override render(): HTMLElement {
    const element = document.createElement('p');
    element.textContent = 'Hello';
    return element;
  }
}

const greeting = new Greeting();
greeting.mount(); // 挂到 document.body
greeting.mount(); // 幂等，不会重复插入
greeting.unmount(); // 移除
greeting.mount(document.body); // 同一个元素重新挂载
```

## 测试

`test/component.test.ts` 使用 happy-dom 提供 `document` / `HTMLElement`，验证：

- `createElement()` 返回 `HTMLElement` 且只渲染一次
- `mount()` 把元件插入指定父节点，重复挂载不产生重复节点
- `unmount()` 移除节点、可重复调用，重新挂载仍复用原元素
- 挂载到不同父节点时抛错
- 默认挂载到 `document.body`
- `HelloComponent` 的渲染结果和点击交互

运行：

```bash
cd web
npm test
```

## 与根项目的关系

`web/` 目前是独立的小项目，有自己的 `package.json` 和依赖，不是根项目的 npm workspace；根目录的 `build`/`typecheck`/`lint`/`test` 不会自动包含它。本目录的改动没有触及 `src/kernel`、`src/gateway`、`src/stores`。

`dist/` 和 `node_modules/` 已被根目录 `.gitignore` 覆盖，不进入版本库。
