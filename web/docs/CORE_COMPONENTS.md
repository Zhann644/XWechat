# Core Components API

本文档记录 `web/src/core` 当前提供的基础元件和方法。

约定：

- **基础元件放 `core`**：Button、Input、Icon、Row、Column、Text 等。
- **业务元件放 `app`**：侧边栏、会话列表、聊天内容等。
- **App 层不写 CSS**：使用链式方法设置布局和样式。
- **CSS 只属于基础元件**：`registerStyle` 不再从 `@/core/index.js` 导出。
- **不使用 option 对象**：配置全部使用链式方法。
- **跨目录使用 `@/`**，同目录使用 `./`，不使用 `../`。

`Size` 是 `number | string`。大多数尺寸方法里：

- `number`：自动补 `px`
- `string`：原样使用，例如 `'100%'`、`'0 1 auto'`

例外：

- `lineHeight(1.5)`：无单位行高；要像素请传 `'20px'`
- `fontWeight(600)`：无单位
- `flex(2)`：无单位
- `grow(2)`、`shrink(0)`：无单位

---

## Component 基类

所有元件继承 `Component`。

### 读取

| 成员 | 说明 |
|---|---|
| `.element` | 当前 DOM 元素 |
| `.isMounted` | 是否已挂载 |
| `.isDisposed` | 是否已释放 |

### 生命周期

| 方法 | 说明 |
|---|---|
| `.mount(parent?)` | 挂载，默认 `document.body`；幂等 |
| `.unmount()` | 卸载；幂等 |
| `.dispose()` | 卸载并释放子元件、事件 |
| `.addChild(child)` | 添加子元件 |
| `.addChildren(children)` | 批量添加子元件 |

`mount / unmount` 不会因为重复调用或错误生命周期抛异常。

子类可以覆盖：

```ts
protected onMount(): void
protected onUnmount(): void
protected onDispose(): void
```

### 事件

```ts
component.on('click', (event) => { ... });
component.listen(document, 'keydown', (event) => { ... });
```

事件方法不接受 options 参数。

### 基础 DOM

```ts
.attr(name, value)
.className(...names)
.toggleClass(name, force?)
.style(property, value)
```

`.style()` 是底层能力。业务代码优先使用下面的语义方法。

### 尺寸和间距

| 方法 | CSS |
|---|---|
| `.width(size)` | `width` |
| `.height(size)` | `height` |
| `.min_width(size)` | `min-width` |
| `.min_height(size)` | `min-height` |
| `.max_width(size)` | `max-width` |
| `.max_height(size)` | `max-height` |
| `.margin(size)` | `margin` |
| `.padding(size)` | `padding` |
| `.grow(factor = 1)` | `flex-grow` |
| `.shrink(factor = 1)` | `flex-shrink` |
| `.basis(size)` | `flex-basis` |

### 布局和视觉

| 方法 | CSS |
|---|---|
| `.display(value)` | `display` |
| `.alignItems(value)` | `align-items` |
| `.justifyContent(value)` | `justify-content` |
| `.flexDirection(value)` | `flex-direction` |
| `.alignSelf(value)` | `align-self` |
| `.background(value)` | `background` |
| `.border(value)` | `border` |
| `.borderTop(value)` | `border-top` |
| `.borderRight(value)` | `border-right` |
| `.borderBottom(value)` | `border-bottom` |
| `.borderLeft(value)` | `border-left` |
| `.borderRadius(size)` | `border-radius` |
| `.overflow(value)` | `overflow` |
| `.overflowX(value)` | `overflow-x` |
| `.overflowY(value)` | `overflow-y` |
| `.cursor(value)` | `cursor` |
| `.position(value)` | `position` |
| `.top(value)` | `top` |
| `.right(value)` | `right` |
| `.bottom(value)` | `bottom` |
| `.left(value)` | `left` |
| `.scrollbar()` | 应用基础滚动条样式 |

示例：

```ts
Row(...)
  .gap(10)
  .padding('12px 0')
  .borderRight('1px solid var(--xw-border)')
  .background('var(--xw-panel)');
```

---

## Signal

`Signal` 不是元件，但 `Text` 的响应式内容依赖它。

```ts
const count = new Signal(0);
count.value;              // 读取
count.value = 1;          // 写入
count.update((v) => v + 1);
const off = count.subscribe((value) => { ... });
off();
```

`Text` 传函数时会自动收集读取的 Signal：

```ts
Text(() => `Count: ${count.value}`);
```

`collect(compute)` 用于自定义依赖收集，返回值和依赖集合。

---

## Layout

基础布局元件：

```ts
Column(...children)
Row(...children)
Empty()
```

`Column` 固定 `flex-direction: column`，`Row` 固定 `flex-direction: row`。

`Column` 和 `Row` 共同具备：

| 方法 | 说明 |
|---|---|
| `.gap(size)` | 子项间距 |
| `.flex(value = 1)` | `flex` 简写；数字不带单位 |
| `.center(axis = 'both')` | 内容居中，支持 `horizontal` / `vertical` / `both` |

`center` 的方向含义：

- Column 的 `horizontal` `→ align-items: center`
- Column 的 `vertical` `→ justify-content: center`
- Row 的 `horizontal` `→ justify-content: center`
- Row 的 `vertical` `→ align-items: center`

`Empty` 是占位元件，基础样式里带 `flex: 1`，没有额外方法。

---

## Typography

`Text`、`Input`、`TextArea` 都继承 `TypographyComponent`，共用：

| 方法 | 说明 |
|---|---|
| `.fontSize(size)` | 字号 |
| `.fontWeight(weight)` | 字重 |
| `.fontFamily(family)` | 字体 |
| `.lineHeight(value)` | 行高；数字按无单位处理 |
| `.letterSpacing(size)` | 字距 |
| `.color(value)` | 文字颜色 |
| `.textAlign(value)` | `left / right / center / justify` |
| `.textTransform(value)` | `none / capitalize / uppercase / lowercase` |
| `.whiteSpace(value)` | `normal / nowrap / pre / pre-wrap / pre-line` |
| `.wordBreak(value)` | `normal / break-all / keep-all / break-word` |
| `.overflowWrap(value)` | `normal / anywhere / break-word` |
| `.textOverflow(value)` | `clip / ellipsis` |
| `.textDecoration(value)` | `none / underline / line-through / overline` |
| `.ellipsis()` | 单行省略，等价于隐藏溢出、nowrap、ellipsis |

示例：

```ts
Text('Hello')
  .fontSize(20)
  .fontWeight(600)
  .lineHeight(1.5)
  .color('var(--xw-text)');

Text('很长的文本').ellipsis();
```

---

## Text

```ts
Text('Hello')
Text(123)
Text(() => `Count: ${count.value}`)
```

特有方法：

| 方法 | 说明 |
|---|---|
| `.text(content)` | 修改内容；内容可以是字符串、数字或函数 |

函数内容会在读取的 Signal 变化时自动重新计算。

---

## Input

```ts
Input()
  .placeholder('you@example.com')
  .type('email');
```

特有方法和成员：

| 方法/成员 | 说明 |
|---|---|
| `.placeholder(value)` | 占位文字 |
| `.type(value)` | `input.type` |
| `.onInput(listener)` | 输入事件 |
| `.onChange(listener)` | 变更事件 |
| `.value` | 读取/设置输入值 |
| `.inputElement` | 原始 `HTMLInputElement` |

`Input` 同时继承 `TypographyComponent`，所以也可以用 `.fontSize()`、`.color()` 等方法。

---

## TextArea

```ts
TextArea()
  .placeholder('写点什么')
  .rows(4);
```

特有方法和成员：

| 方法/成员 | 说明 |
|---|---|
| `.placeholder(value)` | 占位文字 |
| `.rows(value)` | 行数 |
| `.onInput(listener)` | 输入事件 |
| `.value` | 读取/设置内容 |
| `.textAreaElement` | 原始 `HTMLTextAreaElement` |

同样继承 `TypographyComponent`。

---

## Button

```ts
Button('发送')
Button(123)
```

| 成员 | 说明 |
|---|---|
| `.onClick(listener)` | 注册点击监听 |
| `.buttonElement` | 原始 `HTMLButtonElement` |

按钮的 hover、active、disabled、focus 样式由基础 Button 自己提供。

---

## Icon

```ts
Icon('search');
Icon('plus').size(20);
```

当前图标名：

```text
plus, minus, close, search, menu, settings, user, users,
message, send, arrow-up, plugin, check, chevron-down, chevron-up,
chevron-left, chevron-right, more-horizontal, edit, trash,
copy, link, refresh, info, bell, sun, moon, home, folder,
file, heart, star
```

| 方法 | 说明 |
|---|---|
| `.size(size)` | 修改图标宽高 |

`Icon` 默认是装饰性的，带 `aria-hidden="true"`。

---

## IconButton

```ts
IconButton('plus', '新增');
IconButton('settings', '设置').size(40).iconSize(20);
IconButton('trash', '删除').variant('danger');
```

| 方法 | 说明 |
|---|---|
| `.size(size)` | 按钮尺寸，默认 36 |
| `.iconSize(size)` | 图标尺寸，默认 18 |
| `.variant('ghost' \| 'primary' \| 'danger' \| 'selected')` | 视觉变体，默认 `ghost` |
| `.setDisabled(boolean)` | 禁用按钮 |
| `.onClick(listener)` | 继承自 Button |

默认带 `aria-label` 和 `title`。

---

## 示例：App 组合

```ts
export function App(): Component {
  return Row(
    Sidebar(),
    ChatList(state),
    ChatContent(state),
  )
    .alignItems('stretch')
    .overflow('hidden')
    .background('var(--xw-bg)')
    .width('100%')
    .height('100%');
}
```

App 层只负责组合和调用方法，不注册 CSS、不依赖业务 CSS 类名。

---

## 验证命令

```bash
cd web
npm run lint
npm run typecheck
npm test
npm run build
```
