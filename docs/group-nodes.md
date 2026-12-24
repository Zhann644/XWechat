# Group 节点清单

> 所有 Store 路径。`write` 一律返回 `StoreResult<void>`；需要服务端生成的 id/code 时，write 后对同一个 fd `read`。
> 读模型返回纯文本/bytes，不返回 JSON。

## 1. 根节点

| 路径                  | 类型 | 读                                               | 写 / 其他                     |
| --------------------- | ---- | ------------------------------------------------ | ----------------------------- |
| `/group`              | d    | open read；readdir 返回我加入的 gid              | write 拒绝；mkdir/rename 拒绝 |
| `/group/create`       | f    | write 后 read 返回 gid 文本；同 fd 可重复读      | 创建群                        |
| `/group/discover`     | d    | open read；readdir 返回 visibility=public 的 gid | write 拒绝；rmdir/rename 拒绝 |
| `/group/gidof/<gxid>` | f    | open read；read 返回 gid 文本                    | write 拒绝                    |

非成员读字段时使用 `settings.nonMemberRole` 的权限。visibility 只控制 discover，不控制 `/group/gidof`。

## 2. 群节点

| 路径                    | 类型 | 读                            | 写 / 其他                               |
| ----------------------- | ---- | ----------------------------- | --------------------------------------- |
| `/group/<gid>`          | d    | open read；readdir 返回子节点 | write 拒绝；rmdir 需要 `group.dissolve` |
| `/group/<gid>/name`     | f    | `group.read`                  | `group.editName`                        |
| `/group/<gid>/gxid`     | f    | `group.read`                  | `group.editGxid`                        |
| `/group/<gid>/owner`    | f    | `group.read`                  | `owner.transfer`；写 uid 文本           |
| `/group/<gid>/settings` | d    | `group.readSettings`          | 子节点写；见第 3 节                     |

## 3. settings

| 路径                                                          | 类型 | 读              | 写 / 其他                         |
| ------------------------------------------------------------- | ---- | --------------- | --------------------------------- |
| `/group/<gid>/settings/visibility`                            | f    | 文本            | `group.editSettings`              |
| `/group/<gid>/settings/memberRole`                            | f    | role 名         | `roles.manage` / 分配权限         |
| `/group/<gid>/settings/nonMemberRole`                         | f    | role 名         | owner                             |
| `/group/<gid>/settings/formerOwnerRole`                       | f    | role 名         | owner                             |
| `/group/<gid>/settings/roles`                                 | d    | readdir role 名 | 拒绝                              |
| `/group/<gid>/settings/roles/<name>`                          | d    | readdir 字段    | rename 改名；rmdir 删除自定义角色 |
| `/group/<gid>/settings/roles/<name>/rank`                     | f    | 数字文本        | `roles.manage`；写 rank 建角色    |
| `/group/<gid>/settings/roles/<name>/permissions`              | d    | readdir 权限名  | 拒绝                              |
| `/group/<gid>/settings/roles/<name>/permissions/<permission>` | f    | 空              | 写添加；unlink 删除               |

- `owner` 行锁定：rank/permissions 写一律拒绝；
- `owner` / `admin` / `member` / `visitor` 不能 rename/delete；自定义角色可以 rename/rmdir；
- 被成员或 `memberRole` / `nonMemberRole` / `formerOwnerRole` 引用的角色不能删除；
- rename 会同步成员记录和上述三个角色设置字段。

## 4. members

| 路径                         | 类型 | 读                               | 写 / 其他                                                                                                        |
| ---------------------------- | ---- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `/group/<gid>/members`       | d    | `members.read`；readdir 返回 uid | write 拒绝                                                                                                       |
| `/group/<gid>/members/<uid>` | f    | `members.read`；read 返回 role   | 只改已有成员角色：`members.write`；**不能创建成员**；unlink 用 `members.leave`（本人）/ `members.manage`（别人） |

- 目标不存在时 write = `not found`；members 不能直接新建；
- 成员只能由邀请兑换或申请审批通过产生；
- 目标为 owner 时 write/unlink 一律拒绝；
- role 不能写成 `owner` 或 `nonMemberRole`。

## 5. messages

| 路径                                    | 类型 | 读                                | 写 / 其他                                                            |
| --------------------------------------- | ---- | --------------------------------- | -------------------------------------------------------------------- |
| `/group/<gid>/messages`                 | d    | `messages.read`；readdir 返回 mid | `messages.write`：write 正文 bytes；write 后同 fd read 返回 mid 文本 |
| `/group/<gid>/messages/<mid>`           | d    | readdir body/sender/createdAt     | write 拒绝                                                           |
| `/group/<gid>/messages/<mid>/body`      | f    | 正文 bytes                        | 拒绝                                                                 |
| `/group/<gid>/messages/<mid>/sender`    | f    | sender uid 文本                   | 拒绝                                                                 |
| `/group/<gid>/messages/<mid>/createdAt` | f    | 毫秒时间戳文本                    | 拒绝                                                                 |

- mid 由服务端生成 ULID；
- sender 是 uid；
- 成员退出不删除消息，重新加入同一 uid 可以读回。

## 6. invites

| 路径                                    | 类型 | 读                                        | 写 / 其他                                                           |
| --------------------------------------- | ---- | ----------------------------------------- | ------------------------------------------------------------------- |
| `/group/<gid>/invites`                  | d    | `invites.manage`；readdir 返回未过期 code | `invites.manage`：write 创建邀请；write 后同 fd read 返回 code 文本 |
| `/group/<gid>/invites/<code>`           | d    | readdir createdBy/expiresAt               | 非成员 write = 兑换邀请；unlink 撤销                                |
| `/group/<gid>/invites/<code>/createdBy` | f    | uid 文本                                  | 拒绝                                                                |
| `/group/<gid>/invites/<code>/expiresAt` | f    | 毫秒时间戳文本                            | 拒绝                                                                |

- 邀请不带 role；兑换统一使用 `settings.memberRole`；
- 每个 invite 只能使用一次，兑换和删除在同一事务；
- 创建后 24 小时过期；过期后 read/readdir 不返回；
- 非成员创建邀请需要其 `nonMemberRole` 有 `invites.manage`；
- 邀请兑换只需要持有 code，不要求 `invites.manage`。

## 7. applications

| 路径                              | 类型 | 读                                           | 写 / 其他                                                                       |
| --------------------------------- | ---- | -------------------------------------------- | ------------------------------------------------------------------------------- |
| `/group/<gid>/applications`       | d    | `applications.read`；readdir 返回 uid        | write 拒绝                                                                      |
| `/group/<gid>/applications/<uid>` | f    | 本人读自己的；其他人需要 `applications.read` | 本人写 `pending`；`applications.manage` 写 `approved` / `rejected`；unlink 撤回 |

- 申请通过时按 `settings.memberRole` 创建成员，然后删除申请；
- `rejected` 直接删除申请，不保留 rejected 状态；
- 申请通过是 members 的第二条创建路径。

## 8. 通用动作

| 动作      | 规则                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `open`    | 目录用 read；写目录拒绝；文件按权限和写方向                                                                            |
| `read`    | 目录 read = `is a directory`；文件 read 返回内容                                                                       |
| `write`   | 一律返回 void；不返回 code/mid，需要时 write 后同 fd read                                                              |
| `readdir` | 只对目录；文件 = `not a directory`                                                                                     |
| `getattr` | 按权限返回 `{ type, size }`                                                                                            |
| `unlink`  | 只支持 member / invite / application；其他拒绝                                                                         |
| `rmdir`   | 支持 `/group/<gid>` 解散和自定义角色删除；解散需要 `group.dissolve`，角色删除需要 `roles.manage`                       |
| `rename`  | 支持自定义角色 rename：`/group/<gid>/settings/roles/<old>` -> `/group/<gid>/settings/roles/<new>`；需要 `roles.manage` |
| `mkdir`   | 始终拒绝                                                                                                               |

## 9. 不存在的路径

以下路径**不存在**，不要实现：

```text
/group/<gid>/apply
/group/<gid>/join
/group/<gid>/leave
/group/<gid>/create
/group/<gid>/gidof
```

创建只能走 `/group/create`；加入只能走邀请兑换或申请审批；退出只能是 `unlink members/<self>`。
