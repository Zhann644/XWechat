# Group 待办（临时记录）

1. 群主账号删除后群归属
   - 自动转给 admin / 自动解散 / 允许 admin 接管 / 禁止 owner 直接删号，四选一。

2. `gxid` 解析 ✅
   - 已实现 `/group/gidof/<gxid>`；客户端把用户输入先查 gidof，再拼 gid；服务端除 gidof 外只认 gid。
   - 账号侧 `/account/uidof/<uxid>` 已实现；login 只接受 uid。✅

3. 加成员/转让时校验目标 uid 存在
   - 现在 GroupStore 接受任意 uid；需要决定由 gateway、GroupStore 还是账号服务校验。

4. 邀请码生命周期
   - 过期时间、最大使用次数、创建时间、使用记录；目前只有单次使用和手动撤销。

5. 申请人视角
   - 申请人查询自己的 pending/approved/rejected、撤回申请、被拒后重新申请规则。

6. 消息元数据
   - 消息读取目前只有 body；需要 sender、时间等元数据。

7. orphan 消息库 GC
   - 解散群 best-effort 删除失败时留下的消息库，需要扫描/清理任务。

8. CLI 工具链
   - subcommand + `--json`：未做。
   - gxid 输入解析：已做。✅
   - CLI 矩阵测试：已做基础 CLI 测试。✅

## 不打算做（当前设计）

- 消息编辑、撤回；
- 多 owner；
- 建群时直接传 name/visibility；
- GroupStore 重复做账号 token 校验（gateway 是唯一外部入口）。
