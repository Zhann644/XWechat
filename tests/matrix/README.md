# Matrix 测试

```text
tests/matrix/
  core/
    types.ts       Case / Result 类型
    manifest.ts    每个 store 的 node 清单
    cases.ts       生成 path × action × actor × options × fdMode
    driver.ts      执行单个 case 与整张矩阵
  fixtures/
    index.ts       AccountStore / GroupStore fixture 和 actor
  tests/
    completeness.test.ts  每个 path 必须有 11 个 action
    matrix.test.ts        权限、目录、visibility 不变量
    invariants.test.ts    内容 / 邀请码 / uidof / gidof
    account-protocol.test.ts token / continue 新协议
    owner-delete.test.ts  群主删号继承/解散
    store-router.test.ts  StoreRouter 匹配
    gateway.test.ts       gateway verify / uid=0 / WebSocket
    watch-push.test.ts    watch → gateway event 主动推送
  probe.ts         生成 tests/matrix/.generated/ 报告（gitignore）
```

报告不提交；需要审计时运行：

```sh
npm run test:probe
```
