# XWechat Web

当前是最小前端脚手架：一个 `App` 入口加一个按钮。

## 运行

```bash
cd web
npm install
npm run build
npm start
```

打开：

```text
http://localhost:5173/
```

## 你要改的地方

```text
src/app/app.ts   # 当前页面
src/main.ts      # 入口
```

`app.ts` 当前内容是：

```ts
export function App(): Component {
  return Column(Row(Button('Click Me'))).padding('0 150px 0 150px');
}
```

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
.center()                 // 两个方向
.center('horizontal')
.center('vertical')
.center('both')
```

在 `Column` 里，`horizontal` 对应 `align-items: center`；
在 `Row` 里，`horizontal` 对应 `justify-content: center`。

## 命令

```bash
npm run typecheck
npm run lint
npm test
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
