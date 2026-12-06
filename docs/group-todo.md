# Group 待办（临时记录）

1. 群主账号删除后群归属 ✅
   - 随机选择一个 admin 继承 owner；
   - 没有 admin 时解散群并删除消息库；
   - 普通成员删号只删除成员/申请，保留群和消息。
   - AccountStore 通过 Store 接口完成 GroupStore 清理，不直接访问 Group 业务函数。

2. `gxid` 解析 ✅
   - 已实现 `/group/gidof/<gxid>`；客户端把用户输入先查 gidof，再拼 gid；服务端除 gidof 外只认 gid。
   - 账号侧 `/account/uidof/<uxid>` 已实现；login 只接受 uid。✅

3. 加成员/转让时校验目标 uid 存在 ✅
   - 直接加人已移除，members 不能新建；
   - 转让目标必须是已有成员；
   - 邀请/申请产生的成员都来自真实调用者；
   - 不再存在往 members 写入任意 uid 的路径。

4. 邀请码生命周期 ✅
   - 单次使用：已完成。✅
   - 创建后 24 小时过期：已完成。✅
   - 单次使用已经覆盖“最大使用次数”；因此不需要最大次数/使用记录。

5. 申请人视角（部分）
   - 申请人读自己的 pending：已完成。✅
   - 撤回申请：`unlink /applications/<self>`，直接删除。✅
   - 拒绝申请：直接删除，不保留 rejected 状态。✅
   - 被拒或撤回后可以重新申请。✅
   - CLI 还没有 `gwithdraw` 子命令。

6. 消息元数据 ✅
   - 消息表存 sender + created_at。
   - `/messages/<mid>/sender`、`/createdAt` 已暴露。
   - 正文在 `/messages/<mid>/body`。

7. orphan 消息库 GC
   - 解散群 best-effort 删除失败时留下的消息库，需要扫描/清理任务。
   - 未做。

8. CLI 工具链（部分）
   - gxid 输入解析：已做。✅
   - 群命令已适配新角色/邀请/申请模型。✅
   - 基础 CLI 矩阵测试：已做。✅
   - subcommand + `--json`：未做。
   - `gwithdraw`：未做。

## 不打算做（当前设计）

- 消息编辑、撤回；
- 多 owner；
- 建群时直接传 name/visibility；
- GroupStore 重复做账号 token 校验（gateway 是唯一外部入口）。
