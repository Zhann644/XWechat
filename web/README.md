# XWechat Web

现在这里只有一个干净的 Hello World 脚手架。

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

主要改这两个文件：

```text
src/hello/hello.ts   # Hello World 组件
src/main.ts          # 入口
```

`hello.ts` 里用的是项目自己的 `Column / Text / Button / Signal`。

## 命令

```bash
npm run typecheck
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
├── core/          # Component / Signal / 基础元件
├── ui/theme.ts    # 主题 tokens
├── hello/hello.ts # Hello World
└── main.ts
```

当前入口只挂载 `Hello`。聊天、设置、群信息等旧应用代码已经全部清除。
