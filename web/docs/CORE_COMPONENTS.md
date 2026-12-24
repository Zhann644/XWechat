# Core Components API

本文档记录 `web/src/core` 当前提供的基础元件和方法。

约定：

- **基础元件放 `core`**：Button、Input、Icon、Row、Column、Text 等。
- **业务元件放 `app`**：侧边栏、会话列表、聊天内容等。
- **App 层不写 CSS**：使用链式方法设置布局和样式。
- **CSS 只属于基础元件**：`registerStyle` 不再从 `@/core/index.js` 导出。
- **不使用 option 对象**：配置全部使用链式方法。
- **跨目录使用 `@/`**，同目录使用 `./`，不使用 `../`。
- **滚动条样式全局应用**：由主题统一提供，不再需要单独的滚动条方法。
- **返回值显式标注**：命名函数、工厂函数、类方法和 getter 都写返回类型；内联回调和构造器不标。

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
| `.addChild(child)` | 添加子元件；已挂载时立即挂载子元件 |
| `.addChildren(children)` | 批量添加子元件 |
| `.removeChild(child)` | 移除子元件并卸载，不释放子元件 |

`mount / unmount` 不会因为重复调用或错误生命周期抛异常。

子类可以覆盖：

```ts
protected onMount(): void
protected onUnmount(): void
protected onDispose(): void
protected onChildMount(child: Component): void
protected onChildUnmount(child: Component): void
protected onListenerAttach(
  target: EventTarget | 'self',
  type: string,
  listener: EventListener,
): void
protected onListenerDetach(
  target: EventTarget | 'self',
  type: string,
  listener: EventListener,
): void
```

### 事件

```ts
component.on('click', (event) => { ... });
component.listen(document, 'keydown', (event) => { ... });

component.off('click', listener);
component.unlisten(document, 'keydown', listener);
```

事件方法不接受 options 参数。挂载时附加监听器，卸载时移除；`off` 和 `unlisten` 可以手动移除。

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

## Field

标签 + 控件的表单项封装：

```ts
Field('群聊名称', Input().placeholder('群聊名称'));
Field('账号', Input()).labelPosition('top');
```

| 方法 | 说明 |
|---|---|
| `.labelPosition('left' \| 'top')` | 标签在控件左侧（设置页默认）或上方（登录/表单） |
| `.controlWidth(size)` | 固定控件区域宽度，设置页常用来让右侧控件对齐 |

左侧模式下标签与控件同一行，控件靠右；`top` 模式下标签在上、控件占满宽度。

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
| `.text(label)` | 修改按钮文字 |
| `.variant('primary' \| 'danger')` | 视觉变体，默认 `primary` |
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

## Spinner

持续旋转的环形加载条：

```ts
Spinner();
Spinner().size(24);
```

| 方法/成员 | 说明 |
|---|---|
| `Spinner()` | 创建环形加载条 |
| `.size(size)` | 设置宽高，默认 16 |

基础样式使用 `role="status"` 和 `aria-label="加载中"`。

---

## Modal

```ts
const modal = Modal(Text('设置内容'));

modal.close();
```

| 方法/成员 | 说明 |
|---|---|
| `Modal(content)` | 接收一个 `Component` 作为弹窗内容，创建即弹出 |
| `.panelWidth(size)` | 设置弹窗面板宽度 |
| `.panelHeight(size)` | 设置弹窗面板高度 |
| `.contentPadding(size)` | 设置内容区域内边距，传 `0` 可让内容铺满弹窗 |
| `.showClose(show)` | 显示或隐藏右上角关闭按钮，默认显示 |
| `.closeOnEscape(enabled)` | 是否允许 Escape 关闭，默认允许 |
| `.close()` | 播放退出动画，结束后释放弹窗 |
| `.isOpen` | 是否处于打开状态 |

弹窗使用原生 `<dialog>`，由浏览器提供：

- 顶层显示
- 焦点限制
- 背景 inert
- Escape 关闭（可用 `.closeOnEscape(false)` 禁用）
- 关闭后焦点归还

弹窗自身提供：

- 固定高度和宽度，内容超高时在内部滚动
- `::backdrop` 模糊背景
- 进入、退出动画
- 可选右上角关闭按钮（`.showClose(false)` 隐藏）
- 内容区域自动布局

弹窗是临时元件，创建时自动挂载。关闭动画结束后会释放，不能再次打开。

```ts
Modal(Empty());
```

弹窗内容不写业务 CSS，仍然使用基础元件的链式方法组合。

---

## Pages

通用页面切换容器，按照 key 管理页面组件：

```ts
const pages = Pages()
  .page('first', () => FirstPage())
  .page('second', () => SecondPage());
```

| 方法/成员 | 说明 |
|---|---|
| `Pages()` | 创建页面容器 |
| `.page(key, content)` | 注册页面，content 可以是 `Component` 或 `() => Component` |
| `.select(key)` | 切换到指定页面 |
| `.currentPage` | 当前页面 key |
| `.subscribePage(listener)` | 订阅页面切换 |
| `.leave(direction)` | 设置旧页面退出方向，默认 `down` |
| `.enter(direction)` | 设置新页面进入方向，默认 `up` |

`direction` 可选：`up`、`down`、`left`、`right`、`none`。方向表示页面移动方向，`none` 表示只淡入淡出。

默认是向下退出、向上进入。退出方向设置为 x 轴、进入方向设置为 y 轴的例子：

```ts
const pages = Pages().leave('left').enter('down');
```

页面组件按需创建，只挂载当前页面。切换时先让旧页面淡出，退出动画结束后卸载，再挂载新页面并淡入；两个页面不会同时出现，避免相似布局元素互相重叠造成抖动。切换回来时复用原页面组件。所有页面在 `Pages` 释放时一并释放。

页面内容应按照自己的 key 取数据，不要依赖全局选中状态；否则旧页面在淡出期间会跟着全局状态变化，看起来像是瞬间切换而不是淡出。

聊天内容区使用向上退出、向上进入：

```ts
const pages = Pages().leave('up').enter('up');
```

---

## Tabs

```ts
const tabs = Tabs()
  .tab('常规', Text('常规内容'))
  .tab('安全', Text('安全内容'));
```

| 方法/成员 | 说明 |
|---|---|
| `Tabs()` | 创建左右两栏分页元件 |
| `.tab(label, content)` | 添加一个文字分页及其内容 |
| `.select(index)` | 切换到指定分页 |
| `.activeIndex` | 当前分页索引 |

左侧是纵向文字分页，右侧是当前分页内容；默认选中第一个分页。
两个区域都支持独立滚动，可以用 `.height()` 或 `.max_height()` 限制整体高度。
Tabs 内部使用 Pages 管理右侧内容，只挂载当前页。

```ts
const tabs = Tabs()
  .tab('常规', Text('常规内容'))
  .tab('安全', Text('安全内容'))
  .select(1);
```

---

## Menu

菜单列表，把传入的元件纵向排列，适合右键菜单、下拉菜单等场景。

```ts
const menu = Menu(
  MenuItem('复制'),
  MenuItem('粘贴'),
  MenuItem('删除'),
);
```

| 元件 | 说明 |
|---|---|
| `Menu(...children)` | 纵向菜单容器，自动设置菜单样式 |
| `MenuItem(label)` | 单个菜单项，继承 `Button` 的 `.onClick()` |

`MenuItem` 本身也是按钮，支持点击事件和禁用等方法。

---

## Dropdown

下拉菜单/选择控件：

```ts
const theme = Dropdown()
  .placeholder('选择主题')
  .item('深色', 'dark')
  .item('浅色', 'light')
  .onChange((value) => {
    // value 是选项的 value
  });
```

| 方法/成员 | 说明 |
|---|---|
| `.placeholder(value)` | 未选择时的提示文字 |
| `.trigger(component)` | 使用自定义触发控件，替代默认下拉框 |
| `.rotateTrigger(degrees)` | 打开时旋转触发控件，关闭时转回 |
| `.menuAlign('left' \| 'right')` | 菜单相对触发控件的对齐方向，默认左侧 |
| `.item(label, value?)` | 添加一个菜单项，省略 value 时使用 label |
| `.onChange(listener)` | 用户选择选项时触发 |
| `.value` | 读取或设置当前选中值 |
| `.open()` | 打开下拉菜单 |
| `.close()` | 关闭下拉菜单 |
| `.toggle()` | 切换打开状态 |
| `.disabled(disabled)` | 禁用触发器 |
| `.isOpen` | 当前是否打开 |

点击外部或按 `Escape` 会关闭菜单。

打开时会根据触发器周围空间自动选择向下或向上弹出，并把菜单限制在视口内，避免贴边溢出；进入和关闭都会播放下拉动画。

---

## Checkbox

```ts
const remember = Checkbox().onChange((checked) => {
  // checked 为 true / false
});

Row(remember, Text('记住我')).gap(8);
```

| 方法/成员 | 说明 |
|---|---|
| `Checkbox()` | 复选框 |
| `.checked` | 读取或设置选中状态 |
| `.onChange(listener)` | 选中状态变化时触发 |
| `.disabled(disabled)` | 禁用勾选框 |

标签文字在外部通过 `Row` 组合，不内置在控件里。

---

## Switch

```ts
const enabled = Switch().onChange((checked) => {
  // checked 为 true / false
});

Row(enabled, Text('启用通知')).gap(8);
```

| 方法/成员 | 说明 |
|---|---|
| `Switch()` | 开关 |
| `.checked` | 读取或设置选中状态 |
| `.onChange(listener)` | 选中状态变化时触发 |
| `.disabled(disabled)` | 禁用开关 |

标签文字在外部通过 `Row` 组合，不内置在控件里。

---

## 示例：App 组合

```ts
export function App(): Component {
  const content = ChatContent(state);
  const list = ChatList(state, content);

  return Row(
    Sidebar(list),
    list,
    content,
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
npm run build
```
