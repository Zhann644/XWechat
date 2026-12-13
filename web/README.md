# XWechat Web

`web/` 是从零重写的最小 TypeScript Web 元件层，采用接近 ArkUI 的链式 builder 写法，并用最小 Signal + Text 绑定实现局部响应式更新。当前不依赖前端框架，使用 esbuild 打成单个 IIFE 文件。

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
│   ├── component.ts        # 内部基类：DOM、修饰符、子节点、监听器生命周期
│   ├── signal.ts           # 最小 Signal + 依赖收集
│   ├── index.ts            # 对外导出
│   ├── components/
│   │   ├── column.ts       # Column
│   │   ├── row.ts          # Row
│   │   ├── text.ts         # Text（支持 Signal 绑定）
│   │   ├── button.ts       # Button
│   │   ├── input.ts        # Input
│   │   └── index.ts        # 控件统一导出
│   └── main.ts             # 入口：响应式计数器示例
└── test/
    ├── dom.ts              # happy-dom 测试环境
    ├── component.test.ts   # 容器、链式修饰符、生命周期
    ├── controls.test.ts    # Button / Input / Text
    ├── signal.test.ts      # Signal 通知与取消订阅
    └── reactive.test.ts    # Text 与 Signal 的绑定生命周期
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

## 链式 Builder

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

## Signal 与响应式 Text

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

`Text` 也仍然支持静态内容和命令式 `.text()`：

```ts
const title = Text('标题');
title.text('新的标题');
title.text(() => `动态标题 ${count.value}`); // 也可以切换到函数内容
```

## 基础元件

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

### Text

```ts
const title = Text('标题').fontSize(32).fontWeight(FontWeight.Bold);

const count = new Signal(0);
const countText = Text(() => `当前计数: ${count.value}`)
  .fontSize(24)
  .fontWeight(FontWeight.Bold);

title.text('新的标题');
```

- `Text(content)`：内容为字符串、数字，或返回字符串/数字的函数，默认渲染为 `span`。
- 函数内容会自动订阅执行期间读取的 Signal，挂载/卸载时自动管理订阅。
- `.text(content)`：更新内容并返回 `this`；可以传静态值，也可以传函数重新切换为响应式内容。
- 文本更新只修改 `textContent`，不触发 Virtual DOM 或全量重渲染。

### Button

```ts
Button('保存').onClick(() => {
  save();
});
```

- `Button(label)`：label 为字符串或数字。
- `.onClick(handler)`：设置点击回调并返回 `this`；重复调用会替换上一个 `onClick`。
- `buttonElement`：收窄为 `HTMLButtonElement` 的根元素。

### Input

```ts
const input = Input({
  placeholder: '请输入名字',
  value: 'Ada',
  type: 'text',
})
  .onInput((event) => {
    console.log(event.target);
  })
  .onChange(() => {
    console.log('value changed');
  });

input.value = 'Grace'; // 读取/写入当前值
input.inputElement; // HTMLInputElement
```

也可以省略 options，直接传 placeholder：

```ts
Input('请输入名字');
```

- `.onInput(handler)` / `.onChange(handler)`：重复调用会替换上一个同类回调。
- `.placeholder(text)`：更新占位符并返回 `this`。
- `value`：读写当前输入值。
- `inputElement`：收窄为 `HTMLInputElement` 的根元素。

## 链式修饰符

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

## 示例页面

[`src/main.ts`](src/main.ts) 是响应式计数器示例：`count` 是 `Signal(0)`，计数 `Text` 的函数内容读取 `count.value`，点击“增加”调用 `count.update()`，点击“重置”写回 0；`Text` 自动更新，不再手动调用 `.text()` 同步文案。

```bash
cd web
npm run build
npm start
# http://localhost:5173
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

## 测试

测试使用 happy-dom 提供 `document` / `HTMLElement` / 原生控件构造器：

- `test/component.test.ts`：Column/Row 子节点顺序、省略 options 的回调、链式修饰符、重复 mount/unmount、子元件挂载状态、on/listen 生命周期、dispose
- `test/controls.test.ts`：Button/Input/Text 的元素类型、链式事件、卸载后监听失效、Input 值读写、onClick 替换
- `test/signal.test.ts`：变化通知、相同值不通知、取消订阅
- `test/reactive.test.ts`：Text 自动更新、多 Signal 依赖、unmount 停止更新、重新 mount 恢复、嵌套元件生命周期、dispose 后停止更新

```bash
cd web
npm test
```

## 与根项目的关系

`web/` 目前是独立的小项目，有自己的 `package.json` 和依赖，不是根项目的 npm workspace；根目录的 `build`/`typecheck`/`lint`/`test` 不会自动包含它。本目录的改动没有触及 `src/kernel`、`src/gateway`、`src/stores`。

`dist/` 和 `node_modules/` 已被根目录 `.gitignore` 覆盖，不进入版本库。
