# Group 节点清单

> 所有 Store 路径。`write` 一律返回 `StoreResult<void>`，没有业务返回值；需要服务端生成的 id/code 时，write 后对同一个 fd `read`。

## 1. 根节点

| 路径                  | 类型 | 读                                                                            | 写 / 其他                     |
| --------------------- | ---- | ----------------------------------------------------------------------------- | ----------------------------- |
| `/group`              | dir  | open read；readdir 返回我加入的 gid                                           | write 拒绝；mkdir/rename 拒绝 |
| `/group/create`       | file | open read 后 read：一次创建动作，返回 `{ gid }`；同 fd 重复 read 返回同一 gid | write 拒绝                    |
| `/group/discover`     | dir  | open read；readdir 返回 visibility=public 的 gid                              | write 拒绝；rmdir/rename 拒绝 |
| `/group/gidof/<gxid>` | file | open read；read 返回 gid                                                      | write 拒绝                    |

非成员读字段时使用 `settings.nonMemberRole` 的权限。visibility 只控制 discover，不控制 `/group/gidof`。

## 2. 群节点

| 路径                    | 类型 | 读                            | 写 / 其他                                       |
| ----------------------- | ---- | ----------------------------- | ----------------------------------------------- |
| `/group/<gid>`          | dir  | open read；readdir 返回子节点 | write 拒绝；rmdir 需要 `group.dissolve`         |
| `/group/<gid>/name`     | file | `group.read`                  | `group.editName`                                |
| `/group/<gid>/gxid`     | file | `group.read`                  | `group.editGxid`                                |
| `/group/<gid>/owner`    | file | `group.read`                  | `owner.transfer`；目标必须是成员                |
| `/group/<gid>/settings` | file | `group.readSettings`          | `group.editSettings`；角色表另需 `roles.manage` |

## 3. members

| 路径                         | 类型 | 读                               | 写 / 其他                                                                                                        |
| ---------------------------- | ---- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `/group/<gid>/members`       | dir  | `members.read`；readdir 返回 uid | write 拒绝                                                                                                       |
| `/group/<gid>/members/<uid>` | file | `members.read`；read 返回 role   | 只改已有成员角色：`members.write`；**不能创建成员**；unlink 用 `members.leave`（本人）/ `members.manage`（别人） |

- 目标不存在时 write = `not found`；members 不能直接新建；
- 成员只能由邀请兑换或申请审批通过产生；
- 目标为 owner 时 write/unlink 一律拒绝；
- role 不能写成 `owner` 或 `nonMemberRole`。

## 4. messages

| 路径                          | 类型 | 读                                | 写 / 其他                                                                         |
| ----------------------------- | ---- | --------------------------------- | --------------------------------------------------------------------------------- |
| `/group/<gid>/messages`       | dir  | `messages.read`；readdir 返回 mid | `messages.write`：write 创建消息，**无返回值**；write 后同 fd read 返回 `{ mid }` |
| `/group/<gid>/messages/<mid>` | file | `messages.read`；read 返回 body   | write 拒绝；unlink 不支持                                                         |

- mid 由服务端生成 ULID；
- sender 是 uid；
- 成员退出不删除消息，重新加入同一 uid 可以读回。

## 5. invites

| 路径                          | 类型 | 读                                                | 写 / 其他                                                                          |
| ----------------------------- | ---- | ------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `/group/<gid>/invites`        | dir  | `invites.manage`；readdir 返回 code               | `invites.manage`：write 创建邀请，**无返回值**；write 后同 fd read 返回 `{ code }` |
| `/group/<gid>/invites/<code>` | file | `invites.manage`；read 返回 `{ code, createdBy }` | 非成员 write = 兑换邀请（无返回值）；unlink 需要 `invites.manage` 撤销             |

- 邀请不带 role；兑换统一使用 `settings.memberRole`；
- 每个 invite 只能使用一次，兑换和删除在同一事务；
- 非成员创建邀请需要其 `nonMemberRole` 有 `invites.manage`；
- 邀请兑换只需要持有 code，不要求 `invites.manage`。

## 6. applications

| 路径                              | 类型 | 读                                           | 写 / 其他                                                                                            |
| --------------------------------- | ---- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `/group/<gid>/applications`       | dir  | `applications.read`；readdir 返回 uid        | write 拒绝                                                                                           |
| `/group/<gid>/applications/<uid>` | file | 本人读自己的；其他人需要 `applications.read` | 本人申请需要 `applications.apply`；`applications.manage` 审批 `{ status: "approved" \| "rejected" }` |

- 申请通过时按 `settings.memberRole` 创建成员；
- 申请写不会直接创建成员；
- 申请通过是 members 的第二条创建路径。

## 7. 通用动作

| 动作      | 规则                                                      |
| --------- | --------------------------------------------------------- |
| `open`    | 目录用 read；写目录拒绝；文件按权限和写方向               |
| `read`    | 目录 read = `is a directory`；文件 read 返回内容          |
| `write`   | 一律返回 void；不返回 code/mid，需要时 write 后同 fd read |
| `readdir` | 只对目录；文件 = `not a directory`                        |
| `getattr` | 按权限返回 `{ type, size }`                               |
| `unlink`  | 只支持 member / invite；其他拒绝                          |
| `rmdir`   | 只支持 `/group/<gid>`；需要 `group.dissolve`              |
| `rename`  | 始终拒绝                                                  |
| `mkdir`   | 始终拒绝                                                  |

## 8. 不存在的路径

以下路径**不存在**，不要实现：

```text
/group/<gid>/apply
/group/<gid>/join
/group/<gid>/leave
/group/<gid>/create
/group/<gid>/gidof
```

创建只能走 `/group/create`；加入只能走邀请兑换或申请审批；退出只能是 `unlink members/<self>`。
