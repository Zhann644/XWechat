# XWechat Web

当前是最小前端脚手架。

## 运行

```bash
cd web
npm install
npm run dev
```

打开：

```text
http://localhost:5173/
```

`npm run dev` 会同时启动：

- `dev:server`：静态文件服务和 `/ws` 转发
- `dev:client`：监听 `src/` 并自动重新构建 `dist/`

修改 UI 代码后刷新浏览器即可，不需要重启 Web 服务器。也可以分开运行：

```bash
npm run dev:server
npm run dev:client
```

## 你要改的地方

```text
src/app/app.ts   # 当前页面
src/main.ts      # 入口
```

`src/app/app.ts` 是页面入口，按你的需要组合元件。

## 布局方法

`Component` 上可以直接链式设置尺寸：

```ts
Column(Row(Button('Click Me')))
  .min_width(100)
  .max_width(320)
  .center('horizontal');
```

常用方法：

```ts
.width(240)
.height(120)
.min_width(100)
.min_height(80)
.max_width(320)
.max_height(600)
.margin(8)
.grow()
.shrink()
.basis(200)
```

`Column` / `Row` 额外支持：

```ts
.padding(8)
.gap(12)
.flex()                  // flex: 1
.flex(2)
.flex('0 1 auto')
.center()                 // 两个方向
.center('horizontal')
.center('vertical')
.center('both')
```

在 `Column` 里，`horizontal` 对应 `align-items: center`；
在 `Row` 里，`horizontal` 对应 `justify-content: center`。

## Icons 和 IconButton

图标：

```ts
import { Icon } from '@/core/index.js';

Icon('search');
Icon('plus').size(20);
```

当前可用名称：

```text
plus, minus, close, search, menu, settings, user, users,
message, send, arrow-up, plugin, check, chevron-down, chevron-up,
chevron-left, chevron-right, more-horizontal, edit, trash,
copy, link, refresh, info, bell, sun, moon, home, folder,
file, heart, star
```

按钮：

```ts
import { IconButton } from '@/core/index.js';

IconButton('plus', '新增');
IconButton('settings', '设置').size(40).iconSize(20);
IconButton('trash', '删除').variant('danger');
```

`IconButton` 自带：

- `aria-label` 和 `title`
- 图标子元件
- `onClick`
- `variant('ghost' | 'primary' | 'danger' | 'selected')`
- `setDisabled(true | false)`

## 文本样式

`Text` 和 `TextArea` 共用一套链式文本方法：

```ts
Text('Hello')
  .fontSize(20)
  .fontWeight(600)
  .fontFamily('monospace')
  .lineHeight(1.5)
  .letterSpacing(2)
  .color('var(--xw-text)')
  .textAlign('center')
  .textTransform('uppercase')
  .whiteSpace('nowrap')
  .wordBreak('break-word')
  .overflowWrap('anywhere')
  .textOverflow('ellipsis')
  .textDecoration('underline');

TextArea()
  .placeholder('写点什么')
  .fontSize(14)
  .lineHeight('20px');

Input()
  .placeholder('you@example.com')
  .type('email');
```

`Input` / `TextArea` 的配置全部通过方法设置，不再接受 option 参数。`Input.value` 和 `TextArea.value` 仍然可以直接读写。

还可以直接：

```ts
Text('很长的文本').ellipsis();
```

`lineHeight(1.5)` 会写入无单位行高；需要像素时传 `'20px'`。

## 命令

```bash
npm run typecheck
npm run lint
npm run build
```

构建产物：

```text
dist/main.js
```

## 导入规则

- 同一目录：`./xxx.js`
- 跨目录：`@/xxx/xxx.js`，`@` 指向 `src/`
- 不使用 `../`

## 目录

```text
src/
├── app/app.ts     # 当前应用
├── core/          # Component / Signal / 基础元件
├── ui/theme.ts    # 主题 tokens
└── main.ts
```

## 说明

- 当前入口只挂载 `App`。
- 聊天、设置、群信息等旧应用代码已经全部清除。
- lint 使用根目录的 ESLint 规则，已通过。
