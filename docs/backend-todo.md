# 后端待办盘点

> 盘点范围：kernel、gateway、stores、后端测试与相关文档。
>
> 不包含 Web 前端/静态服务/UI 的待办；那部分见 [frontend-todo.md](frontend-todo.md)。
>
> 共 **13 条**：P0 **3** 条、P1 **7** 条、P2 **3** 条。
>
> TLS/WSS 属于部署边界，详细盘点放在前端文档 P0-1，本文不重复。
>
> 状态：只读盘点，不修改实现。

## P0：正确性 / 数据安全

### 1. 群主删号清理是 best-effort，可能留下悬空 owner

证据：

- `src/stores/account.ts:507-550`：`cleanupGroups` 在找不到 GroupStore、读失败、转让失败时直接跳过
- `src/stores/account.ts:906-912`：先 `await cleanupGroups(uid)`，完成后无条件删除账号
- 群主转让失败时没有重试、回滚或失败上报

影响：

- 账号删除成功，但群 owner 仍指向已删除账号
- 群无法正常转让/解散，除非后续人工修复

建议：

- 明确“删除账号前必须完成群清理成功”或引入持久化 cleanup outbox
- 清理失败返回错误，或记录待处理任务
- 至少对群主删除路径做一次可重试的补偿

### 2. orphan 消息库 GC 未实现

证据：

- `docs/group-todo.md:36-38`
- `docs/group-model.md:372-373`
- `src/stores/group.ts` 解散群时只 best-effort 删除消息文件

影响：

- 解散失败后留下 `data/groups/<shard>/<gid>.db`
- 长期运行会积累孤儿文件

建议：

- 增加启动扫描或显式 GC
- 以 index 中的 gid 集合为准，删除不存在的消息库
- 增加测试覆盖“删除失败留下文件后再 GC”

### 3. 邀请过期是惰性清理

证据：

- `src/stores/group.ts` 的 `invite()` 在读取时判断过期并删除
- `pruneInvites()` 只在对应路径访问时执行

影响：

- 长期无人访问的过期邀请会留在 index.db
- 过期数据没有后台清理

建议：

- 在 GroupStore 初始化或定期任务中执行 prune
- 或明确接受惰性清理，并在文档中写清

## P1：安全 / 运维边界

### 4. Gateway 没有连接级限流/空闲超时/心跳

证据：

- `src/gateway/ws.ts` 只处理握手、文本帧、ping/pong、close
- `src/gateway/server.ts` 没有连接数上限、速率限制、idle timeout
- 没有应用层心跳超时

影响：

- 慢连接/死连接可能长期占用
- 恶意本机进程可以高频发帧

建议：

- 增加连接数、帧速率、空闲时间限制
- 定期 ping 并关闭无响应连接
- 记录连接生命周期指标

### 5. Origin 校验允许任意回环端口跨端口

证据：

- `src/gateway/server.ts:originAllowed`：回环 origin + 回环 host 即通过
- Web 静态服务在 3082，gateway 在 3081

影响：

- 任何本机网页都可以尝试连接 gateway
- 没有 CSRF token / 一次性握手凭证

建议：

- 保留跨端口是为了 Web；可增加一次性连接 token
- 或限制允许的 Web 端口列表

### 6. 没有账号/群操作限流

证据：

- `README.md` 当前限制
- gateway 只转发，AccountStore/GroupStore 没有频率控制

影响：

- 本机或受控网络中可高频注册、登录、发消息、创建邀请

建议：

- 在 gateway 或 store 增加简单速率限制
- 对登录失败、邀请创建、消息发送分别限额

## P1：一致性与存储

### 7. AccountStore 每次修改全量重写 state

证据：

- `src/stores/account.ts` 的 `mutate` 执行 `DELETE FROM state` 后重写所有行
- 单进程、同步 SQLite

影响：

- 账号数增长后写放大明显
- 并发写入依赖进程串行

建议：

- 改为按 uid upsert
- 如果多进程部署，换共享数据库和事务模型

### 8. 数据库 schema 不做迁移

证据：

- `docs/node-spec.md` 明确“不做迁移，删除 data 重建”
- AccountStore / GroupStore 启动直接建新 schema

影响：

- 生产数据升级必须停机删库
- 旧数据没有自动迁移路径

建议：

- 至少在启动时检测 schema 版本并给出明确错误
- 或提供一次性迁移脚本

### 9. Account 删除与 Group 清理不在同一事务

证据：

- `src/stores/account.ts:507-550` 跨 store 调用
- AccountStore 和 GroupStore 使用不同 SQLite 连接/文件

影响：

- 群清理成功、账号删除失败，或反之
- 没有跨 store 原子性

建议：

- 设计补偿任务/outbox
- 或接受最终一致并记录可恢复状态

### 10. 文档仍有一处旧的账号删除描述

证据：

- `docs/group-model.md:374` 仍写“账号删除保留 groups 和消息，群主字段保留”
- 当前实现已经支持 admin 继承/无 admin 解散

影响：

- 文档与实现不一致

建议：

- 更新该段为当前行为
- 在测试/实现变更时同步检查该段

## P2：测试覆盖缺口

### 11. 群主删号测试只覆盖单 admin

证据：

- `tests/matrix/tests/owner-delete.test.ts`
- 只测一个 admin 继承、无 admin 解散

缺口：

- 多个 admin 的随机选择
- 清理中途失败
- GroupStore 未挂载
- 旧 owner unlink 失败

建议：

- 增加多 admin/失败注入测试
- 至少断言清理失败不会静默成功

### 12. L2 Kernel 层测试仍偏少

证据：

- `docs/test-plan.md` 的 L2 目标
- 现有测试主要覆盖 matrix、gateway、WebSocket bridge/静态服务

缺口：

- kernel registry/路径路由/句柄生命周期的独立测试
- 热重载与 store dispose

建议：

- 补 Kernel/Registry 的边界测试
- 不重复 L1 的全矩阵

### 13. 邀请惰性清理、过期 readdir 无独立测试

证据：

- `tests/matrix/tests/invariants.test.ts` 有“邀请过期后不能再兑换”
- 没有测试过期后 readdir/后续 prune 行为

建议：

- 补过期邀请不出现在 readdir
- 补多次访问后行被删除

## P3：明确的“不打算做”

以下来自当前设计，不建议重复开发：

- 消息编辑/撤回
- 多 owner
- 建群时直接传 name/visibility
- GroupStore 重复校验账号 token（gateway 是唯一外部入口）
- 邀请最大使用次数/使用记录（单次使用已覆盖）

## 建议顺序

```text
1. 群主删号清理失败处理 / 可重试
2. orphan 消息库 GC
3. 文档 group-model 旧描述
4. Gateway 连接限流/心跳
5. 测试补多 admin 与清理失败
```
