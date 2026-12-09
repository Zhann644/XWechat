# Store 节点规范

> 状态：草案。先规范节点，再改实现。
>
> 与旧 `account-model.md` / `group-model.md` 冲突时，以本文件为准。
>
> 目标：读模型不再返回 JSON。每个节点只有两种形态：`f`（文件）或 `d`（目录）。
> `Bytes2JSON` / `JSON2Bytes` 删除后，`typecheck` 报错的位置就是需要迁移的写入/读取点。

## 1. 基本原则

1. **每个节点必须标成 `f` 或 `d`**。
   - `f`：有单值，`read` 返回原始文本或原始 bytes。
   - `d`：只能 `readdir`，字段由子节点提供。
2. **读取不返回 JSON**。
   - 字符串字段直接返回 UTF-8 文本。
   - 消息正文直接返回原始 bytes。
   - 二进制输入用显式分隔符，例如 `/account/verify` 的 `uid\0token`。
3. **动作节点仍然是原子操作**。
   - `/account/token` 只返回 token 文本，不返回过期时间。
   - `/account/register` 只接收密码文本，uid 由服务端生成。
   - `/account/login` 只接收密码文本，uid 从 `Credential` 取。
   - `/account/verify` 接收 `uid\0token`。
4. **服务端生成的 id 在同一个 fd 上以文本返回**。
   - `write /group/create` 后 `read` 得到 gid 文本。
   - `write /group/<gid>/invites` 后 `read` 得到 code 文本。
   - `write /group/<gid>/messages` 后 `read` 得到 mid 文本。
5. **不做迁移**。
   - 结构变化直接删除数据库重建：`data/accounts.db`、`data/groups/`。
   - 不写 `ALTER TABLE`，不保留旧 `state` / 旧 invites 列。

## 2. Account

### 2.1 认证节点

| 路径                      | 类型 | 读                      | 写                                      |
| ------------------------- | ---- | ----------------------- | --------------------------------------- |
| `/account/token`          | f    | token 文本              | 拒绝                                    |
| `/account/register`       | f    | 拒绝                    | 密码文本；uid 服务端生成；不再接收 uxid |
| `/account/login`          | f    | 拒绝                    | 密码文本；uid 来自 `Credential`         |
| `/account/uidof/<uxid>`   | f    | uid 文本                | 拒绝                                    |
| `/account/logout`         | f    | 拒绝                    | 空写入，删除当前 token session          |
| `/account/verify`         | f    | 拒绝                    | `uid\0token`；仅 gateway 的 uid=0 身份  |
| `/account/continue`       | d    | readdir `uid` / `token` | 空写入：续期当前 token session          |
| `/account/continue/uid`   | f    | uid 文本                | 拒绝                                    |
| `/account/continue/token` | f    | token 文本              | 拒绝                                    |

- `/account/token` 是原子读动作：同一个 fd 重复 read 返回同一个 token。
- `/account/continue` **本身是写动作**：`write /account/continue` 只做续期，不返回聚合值；续期成功后，读子节点拿 `uid` / `token`。
- `/account/continue/uid` 和 `/account/continue/token` 只读取当前凭据对应值，不产生续期副作用；需要续期时先写父节点。
- `/account/register` 不再注册 `uxid`；`uxid` 是 profile 字段，注册后单独写入。
- `/account/verify` 的 `\0` 是二进制分隔符，不使用 JSON。

### 2.2 账号目录

| 路径                      | 类型 | 读               | 写               |
| ------------------------- | ---- | ---------------- | ---------------- |
| `/account`                | d    | readdir 所有 uid | 拒绝             |
| `/account/<uid>`          | d    | readdir 字段     | 拒绝             |
| `/account/<uid>/uxid`     | f    | 文本             | 仅本人           |
| `/account/<uid>/nickname` | f    | 文本             | 仅本人           |
| `/account/<uid>/email`    | f    | 文本             | 仅本人           |
| `/account/<uid>/password` | f    | 拒绝             | 仅本人，密码文本 |

- `password` 不出现在 readdir。
- 没有 `/account/<uid>` 的聚合 JSON 读取。

## 3. Group

### 3.1 顶层与群基础节点

| 路径                                    | 类型 | 读                                       | 写 / 其他                                         |
| --------------------------------------- | ---- | ---------------------------------------- | ------------------------------------------------- |
| `/group`                                | d    | readdir 我加入的群                       | 拒绝                                              |
| `/group/create`                         | f    | write 后 read 得 gid 文本                | 创建群                                            |
| `/group/discover`                       | d    | readdir public 群                        | 拒绝                                              |
| `/group/gidof/<gxid>`                   | f    | gid 文本                                 | 拒绝                                              |
| `/group/<gid>`                          | d    | 群根                                     | rmdir 解散                                        |
| `/group/<gid>/name`                     | f    | 群名文本                                 | 有权限时写文本                                    |
| `/group/<gid>/gxid`                     | f    | gxid 文本                                | 有权限时写文本                                    |
| `/group/<gid>/owner`                    | f    | owner uid 文本                           | 写 uid 文本；owner 转让                           |
| `/group/<gid>/settings`                 | d    | readdir 设置字段                         | 子字段写，见 3.2                                  |
| `/group/<gid>/members`                  | d    | readdir 成员 uid                         | 拒绝                                              |
| `/group/<gid>/members/<uid>`            | f    | role 文本                                | 写 role 文本；unlink 退出/移除                    |
| `/group/<gid>/messages`                 | d    | readdir mid；write 后 read 得 mid 文本   | 写消息正文创建消息                                |
| `/group/<gid>/messages/<mid>`           | d    | readdir body/sender/createdAt            | 拒绝                                              |
| `/group/<gid>/messages/<mid>/body`      | f    | 正文 bytes                               | 拒绝                                              |
| `/group/<gid>/messages/<mid>/sender`    | f    | sender uid 文本                          | 拒绝                                              |
| `/group/<gid>/messages/<mid>/createdAt` | f    | 毫秒时间戳文本                           | 拒绝                                              |

`watch /group/<gid>/messages` 可订阅新消息；Kernel 会主动推
`{ kind: 'created', path: '/group/<gid>/messages/<mid>' }` 事件。
| `/group/<gid>/invites`                  | d    | readdir code；write 后 read 得 code 文本 | 创建邀请                                          |
| `/group/<gid>/invites/<code>`           | d    | readdir createdBy/expiresAt              | write 兑换邀请；unlink 撤销                       |
| `/group/<gid>/invites/<code>/createdBy` | f    | uid 文本                                 | 拒绝                                              |
| `/group/<gid>/invites/<code>/expiresAt` | f    | 毫秒时间戳文本                           | 拒绝                                              |
| `/group/<gid>/applications`             | d    | readdir 申请人 uid                       | 拒绝                                              |
| `/group/<gid>/applications/<uid>`       | f    | 状态文本                                 | 本人写申请；管理写 approved/rejected；unlink 撤回 |

- `/group/<gid>/invites/<code>` 从单文件改成目录；`code` 直接来自路径，不再重复返回。
- `/group/<gid>/messages/<mid>` 从“正文文件”改成目录；正文移动 `body`。
- `/group/<gid>/messages` 的 write 接收正文 bytes，不再接收 `{ body }`。
- `/group/<gid>/invites` 的 write 接收空写入，不再接收 JSON。
- `/group/<gid>/owner` 的 write 接收 uid 文本，不再接收 `{ uid }`。
- `/group/<gid>/members/<uid>` 的 write 接收 role 文本，不再接收 `{ role }`。
- `/group/<gid>/applications/<uid>` 的 write 接收 `pending` / `approved` / `rejected` 文本，不再接收 `{ status }`。

### 3.2 Settings 子节点

| 路径                                                          | 类型 | 读                       | 写                                           |
| ------------------------------------------------------------- | ---- | ------------------------ | -------------------------------------------- |
| `/group/<gid>/settings/visibility`                            | f    | `private` / `public`     | 有 `group.editSettings` 时写                 |
| `/group/<gid>/settings/memberRole`                            | f    | role 名                  | 有 `roles.manage` / 分配权限时写             |
| `/group/<gid>/settings/nonMemberRole`                         | f    | role 名                  | owner 写                                     |
| `/group/<gid>/settings/formerOwnerRole`                       | f    | role 名                  | owner 写                                     |
| `/group/<gid>/settings/roles`                                 | d    | readdir role 名          | 拒绝                                         |
| `/group/<gid>/settings/roles/<name>`                          | d    | readdir rank/permissions | 拒绝                                         |
| `/group/<gid>/settings/roles/<name>/rank`                     | f    | 数字文本                 | 有 `roles.manage` 时写；写 rank 自动创建角色 |
| `/group/<gid>/settings/roles/<name>/permissions`              | d    | readdir 权限名           | 拒绝                                         |
| `/group/<gid>/settings/roles/<name>/permissions/<permission>` | f    | 空                       | 写入即添加权限；unlink 删除权限              |

- `owner` 角色行只读；写 rank 或 permissions 都返回 `permission denied`。
- 没有角色删除；删除权限用 unlink。
- 多字段更新不是跨节点事务；如果以后需要“整表原子更新”，再加 commit 动作节点，不恢复 JSON。

## 4. 删除 JSON 辅助函数

最终删除：

```ts
Bytes2JSON;
JSON2Bytes;
```

处理顺序：

1. 先按本文档改 Store 节点；
2. 删除两个 helper；
3. 跑 `npm run typecheck`；
4. 所有报错点就是剩余 JSON 读写；
5. 修完后跑 `npm run lint` 和矩阵测试。

## 5. 数据库重建

当前没有迁移策略。结构变更时：

```sh
rm -rf data
```

或至少删除：

```text
data/accounts.db
data/groups/
```

Store 启动时用新 schema 重建。不要保留旧 `state`、旧 invites 列、旧 message 表结构。

## 6. 数据驱动路由

字段模型不再写成散落的 `switch`，而是路由表：

```ts
router.addRoute(
  'open',
  '/<gid>/messages/<mid>/body',
  async (cred, path, options, gid, mid) => {
    // open 原参数 + gid + mid
  },
);
```

- `fn` 的类型是 `StoreCallFn`，来自 `MethodName<Store>`，和 `StoreCallRequest` 放在一起。
- `on` 用 `<name>` 表示路径参数。
- `handle` 参数顺序：**方法原参数在前，路径参数在后**。
- `PathParams<'/<gid>/messages/<mid>/body'>` 得到 `[string, string]`；占位符名字只用于路径匹配，不进入 handler 参数类型。
- 精确路径优先于参数路径；同一个 `fn + on` 只允许一条路由。

类型位置：

```text
src/utils/method.ts         MethodName<T>
src/kernel/store-utils.ts   StoreCallFn / PathParams / StoreRoute
```

## 7. 待确认

1. `/account/continue` 的子节点读取是否要求先成功 write 父节点；建议不强制，但只有 write 父节点才续期。
2. Group settings 的字段写入是否需要额外的 commit 节点保证多字段原子性。
3. `/group/<gid>/messages/<mid>` 改成目录后，旧正文路径是否保留兼容；当前设计选择不保留。
4. `/group/create` 是否保持 `f` 动作节点，还是拆成 `/create/gid`；本文档选择保持 `f` 并直接读 gid 文本。
