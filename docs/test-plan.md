# 测试矩阵与自动化方案

> 目标：把“所有 action × 所有节点 × 所有身份”的行为都变成可枚举、可生成、可校验的矩阵，而不是靠几十个手写用例碰运气。

## 1. 分层

| 层            | 测什么                                           | 特点                             |
| ------------- | ------------------------------------------------ | -------------------------------- |
| L1 Store 矩阵 | AccountStore / GroupStore 的权限、错误码、副作用 | 快，直接在内存/临时目录跑        |
| L2 Kernel     | 路由、vm、挂载、fd、commit                       | 覆盖真实 socket，不重复所有 cell |
| L3 Gateway    | Credential 注入、continue 捕获、游客断连         | 覆盖传输/身份层                  |
| L4 CLI        | 命令解析、token 文件、输出                       | 每个命令至少允许 + 拒绝各一条    |

L1 负责“业务规则全量”，L2-L4 负责“集成链路代表样例”。不要让 e2e 重复 L1 的每个 cell。

## 2. Action 清单

Store 动作固定为：

```text
open / read / write / readdir / getattr / unlink / rmdir / rename / mkdir / close
```

### 2.1 固定动作模板

**每个节点都要跑满 10 个动作，不按“允许的动作”裁剪。**

对每个节点：

| 动作      | 怎么测                                                                                                   |
| --------- | -------------------------------------------------------------------------------------------------------- |
| `open`    | 每个 actor × `read` / `write` / `readWrite` 三种 options 全跑，分别断言成功或错误                        |
| `read`    | 用该节点能拿到的读 handle 调 read；目录要断言 `is a directory`；无 handle 用非法 fd 断言 `fd not exists` |
| `write`   | 用该节点能拿到的写 handle 调 write；目录、只读节点、无写权限分别断言错误                                 |
| `readdir` | 用目录 handle 或文件 handle 调；文件要断言 `not a directory`；无读权限断言拒绝                           |
| `getattr` | 每个 actor 都调一次，目录/文件/不可见节点分别断言                                                        |
| `unlink`  | 每个 actor 都调一次，目录、字段、不存在路径都要测                                                        |
| `rmdir`   | 每个 actor 都调一次，文件、非空目录、无权限、不存在路径都要测                                            |
| `rename`  | 每个 actor 都调一次，同路径、跨节点、目标存在、无权限都要测                                              |
| `mkdir`   | 每个 actor 都调一次，已存在、父不存在、无权限都要测                                                      |
| `close`   | 有效 fd、重复 close、非法 fd、open 被拒绝后的 close 都要测                                               |

fd 动作本身不带 Credential，所以 `read/write/readdir/close` 每个节点只需要一组 handle 变体；`actor` 维度用于 `open/getattr/unlink/rmdir/rename/mkdir`。

### 2.2 Account 节点

全部 10 个动作都要跑：

```text
/account
/account/token
/account/register
/account/login
/account/continue
/account/logout
/account/verify
/account/<uid>
/account/<uid>/uxid
/account/<uid>/nickname
/account/<uid>/email
/account/<uid>/password
/account/<不存在>
/account/<uid>/<不存在>
```

必测的语义包括：

- 目录 `read` 被拒绝（`is a directory`）；
- 文件 `readdir` 被拒绝（`not a directory`）；
- 目录 `write` 被拒绝；
- `mkdir` / `rename` 始终拒绝；
- 字段 `unlink` 拒绝；
- 账号 `rmdir` 只允许本人；
- 认证节点的 read/write 方向限制。

### 2.3 Group 节点

全部 10 个动作都要跑：

```text
/group
/group/create
/group/discover
/group/<gid>
/group/<gid>/name
/group/<gid>/gxid
/group/<gid>/owner
/group/<gid>/settings
/group/<gid>/members
/group/<gid>/members/<uid>
/group/<gid>/messages
/group/<gid>/messages/<mid>
/group/<gid>/invites
/group/<gid>/invites/<code>
/group/<gid>/applications
/group/<gid>/applications/<uid>
/group/<gid>/apply
/group/<gid>/join
/group/<gid>/leave
/group/<不存在>
/group/<gid>/<不存在>
```

必测的语义包括：

- 目录 `read`、目录 `write`、文件 `readdir`；
- `messages` 目录在 public/meta/private 下对非成员都拒绝；
- `members` 目录在 meta/private 下拒绝，public 下允许；
- owner/admin/member/outsider/guest/anon 的行为；
- 邀请码单次、申请审批、群主转让、退出群、解散群；
- `mkdir` / `rename` 的拒绝；
- 不存在路径在所有动作下的错误。

### 2.4 矩阵规模

L1 的维度：

```text
store × node × action × actor × openOptions × fdMode
```

其中：

- `open`：actor × 3 种 options；
- `getattr/unlink/rmdir/rename/mkdir`：actor；
- `read/write/readdir/close`：node × fdMode，fdMode 包含有效/无效/关闭后/错误类型。

估算：

- Account：约 12 节点 × 10 动作 × 6 身份 ≈ 700+ cells；
- Group：约 20 节点 × 10 动作 × 9 身份 ≈ 1800+ cells；
- 总计数千条，必须由矩阵生成，不手写。

## 3. 身份与 fixture

### Account fixture

```text
anon        uid='', token=''
guest       游客 token
alice       登录用户
bob         另一个登录用户
expired     过期 token
invalid     不存在的 token
```

### Group fixture

```text
owner       群主
admin       管理员
member      普通成员
outsider    登录但非成员
guest       游客（uid=''）
anon        uid='' 且 token=''
private/meta/public 三种 visibility
pendingApplicant 已申请用户
invitedUser      持有效邀请码用户
```

fixture 需要预先准备：

- 一个 private 群、一个 meta 群、一个 public 群；
- 一个 owner/admin/member/outsider；
- 一条消息、一个未使用邀请码、一个待审批申请；
- 一个空群（验证消息库懒创建）。

## 4. Case 数据结构

```ts
type Actor =
  | 'anon'
  | 'guest'
  | 'alice'
  | 'bob'
  | 'owner'
  | 'admin'
  | 'member'
  | 'outsider'
  | 'deleted';

type Action =
  | 'open'
  | 'read'
  | 'write'
  | 'readdir'
  | 'getattr'
  | 'unlink'
  | 'rmdir'
  | 'rename'
  | 'mkdir'
  | 'close';

type FdMode = 'valid' | 'invalid' | 'closed';

type Case = {
  id: string;
  actor: Actor;
  action: Action;
  path: string;
  openOptions?: StoreOptions;
  readDirOptions?: ReadDirOptions;
  bytes?: Bytes;
  to?: string;
  fdMode?: FdMode;
  expect:
    | { kind: 'ok'; verify?: (snapshot: Snapshot) => void }
    | { kind: 'error'; error: StoreError };
};
```

- **不允许用 `n/a` 跳过动作**；“这个动作不被允许”本身就是 expected error；
- 每个节点必须有 10 个 action 的 case；目录的 read、文件的 readdir、目录的 write 都要显式断言；
- fd 动作按 `fdMode` 覆盖有效 fd、非法 fd、关闭后 fd；
- 允许的 case 可以带 `verify` 检查副作用；
- 拒绝的 case 默认检查“状态快照不变”。

## 5. Driver

`tests/matrix/driver.ts`：

1. 每个 case 用全新 fixture（或 reset 到已知状态）；
2. 根据 actor 取 Credential；
3. `open` 按 `actor + openOptions` 调用，断言成功/错误；
4. `read/write/readdir/close`：
   - `fdMode='valid'`：先按 case 的 `openOptions` 拿到有效 fd，再执行动作；
   - `fdMode='closed'`：拿到 fd 后先 close，再执行动作；
   - `fdMode='invalid'`：直接用不存在的 fd；
   - 目录 read、文件 readdir、目录 write 都从这里覆盖；
5. `getattr/unlink/rmdir/rename/mkdir` 直接调用；
6. 断言错误码；
7. 拒绝 case 做 before/after 快照比较；
8. 允许 case 执行 `verify`。

需要注意：

- `read/write/readdir/close` 依赖 fd，case 要声明“先 open 的 options”；
- 同一个路径的读/写权限不同，不能只测 open；
- `close` 后再次 read/write 要单独测；
- 无效 fd 单独测。

## 6. 自动探测（probe）

手写 expected 前，先自动跑一遍实际行为：

```text
tests/matrix/probe.ts
  ├─ 生成所有 node × action × actor × openOptions × fdMode 组合
  ├─ 每个组合在独立 fixture 上执行
  ├─ 输出 tests/matrix/reports/actual.json
  └─ 输出 tests/matrix/reports/action-matrix.md
```

报告列：

| case | actor | action | path | options | result | error | stateChanged |
| ---- | ----- | ------ | ---- | ------- | ------ | ----- | ------------ |

流程：

1. 先跑 probe，人工 review 实际行为；
2. 把确认过的行为写进 `tests/matrix/*.cases.ts`；
3. probe 只作为生成/审计工具，不作为最终断言；
4. 矩阵 completeness test 保证每个 cell 都有 expected，不允许 `n/a` 跳过。

不要把 expected 从实现里推导出来，否则测试会跟着 bug 走。

## 7. 完整性 gate

`tests/matrix/completeness.test.ts`：

- 每个 path 必须出现，不做“按规则缩减”；
- 每个 node 必须出现全部 10 个 action；
- `open` 覆盖 actor × 3 种 options；
- `getattr/unlink/rmdir/rename/mkdir` 覆盖 actor；
- `read/write/readdir/close` 覆盖 `fdMode`；
- 每个 cell 必须在 cases 里出现且只能出现一次；
- 缺 cell、重复 cell、没有 expected 都失败；
- 不允许用 `n/a` 绕过“动作不被允许”；不被允许就是 expected error；
- 统计每类 action 的 allowed/denied 数量，输出报告。

Manifest 可以手写，也可以从节点表生成；手写更可控。

## 8. 分层执行

### L1 Store 矩阵

- AccountStore：`:memory:`
- GroupStore：一个 suite 复用一个临时根目录，case 之间 reset 表，不重建目录
- 覆盖全部 permission/错误码/副作用
- 这是数量最大的一层
- **L1 全矩阵目标：30 秒内完成**；用复用 store、批量 reset、避免每 case 起进程的方式控制

### L2 Kernel

只跑代表用例：

- `/account/*` 路由、`Credential` 注入、fd 跨 socket；
- `/group/*` 路由、vm externals、消息库路径；
- 挂载点错误、未知方法。

### L3 Gateway

- 游客 token / continue / logout；
- `/account/verify` 校验、uid=0 客户端禁用；
- group 请求的 Credential；
- malformed frame / 无效 credential；
- 游客断连自动 logout。

### L4 CLI

CLI 改成 **one-shot subcommand**，不再自己发明 `gcreate` / `gsend` 这种平铺命令。

```text
xwechat [--json] [--token-file <path>|--no-token] <command> <subcommand> ...

account register <password> [uxid]
account login <uid|uxid> <password>
account whoami
account get <uxid|nickname|email>
account set <uxid|nickname|email> <value>
account passwd <new-password>
account list
account logout
account delete

group create
group list
group discover
group info <gid>
group get <gid> <name|gxid|owner|settings>
group name <gid> <value>
group gxid <gid> <value>
group settings <gid> <json>
group member list <gid>
group member get <gid> <uid>
group member add <gid> <uid> [admin|member]
group member remove <gid> <uid>
group owner transfer <gid> <uid>
group message send <gid> <body>
group message list <gid> [offset] [limit]
group message get <gid> <mid>
group invite create <gid> [admin|member]
group invite list <gid>
group invite get <gid> <code>
group invite revoke <gid> <code>
group application list <gid>
group application get <gid> <uid>
group application approve <gid> <uid>
group application reject <gid> <uid>
group join <gid> [code]
group apply <gid>
group leave <gid>
group delete <gid>
```

- `--json`：stdout 只输出 `{"ok":true,"value":...}` 或 `{"ok":false,"error":"..."}`，退出码 0/1；
- 默认人类可读输出；
- `--token-file` / `--no-token` 是全局参数；
- L4 对每个 subcommand 至少测：成功、未登录/无权限、参数错误；
- 测试不再用 `output.includes(...)`，直接解析 JSON。

## 9. 账号校验

现状问题：`GroupStore` 的 owner/member 直接来自 `Credential.uid`，不校验账号 token。任何客户端只要填一个 uid 就能冒充群主/成员。

要求：

- 所有群动作先校验账号 session；无效/过期/已删除账号拒绝；
- 校验通过后，使用 **token 解析出的 uid**，不再使用客户端填的 `cred.uid`；
- 不能把校验逻辑复制到 GroupStore；也不能靠 gateway 单独校验，因为 kernel 直连也要安全。

推荐方案：

```ts
interface CredentialVerifier {
  verify(credential: Credential): StoreResult<{ uid: string }>;
}
```

- `AccountStore` 实现 `verify`：查 token hash、uid、过期时间；
- `Kernel` 持有 verifier，`AccountStore` 挂载时注册；
- `GroupStore` 在每个 `open`/`getattr`/`unlink`/`rmdir`/`rename`/`mkdir` 前调用 verifier；
- 群动作里的 uid 一律用 verifier 返回的 uid；
- verifier 不存在时 GroupStore 一律拒绝，避免静默降级。

备选：

- GroupStore 只读打开 AccountStore 的 DB：实现简单，但把账号 schema 耦合进群 store；
- Gateway 先 continue 再转发：只保护 gateway，保护不了 kernel 直连和 CLI 直连。

测试矩阵中，`deleted account` / `invalid token` / `expired token` 这几个 actor 依赖 verifier；在 verifier 落地前先标为待实现，不伪造通过。

## 10. 特殊不变量

这些不靠矩阵，单独写：

- `/group/create` 原子创建，同 fd 幂等；
- 群创建失败不留下 index/消息库；
- 消息库第一次发消息才创建；
- 解散群删除 index 行，消息文件 best-effort；
- 账号删除清理群 members/applications，保留群和消息；
- logout 只吊销当前 token；
- 改密码不踢 token；
- uxid/gxid 唯一、长度、保留字；
- uid/gid 不可 rename；
- `readdir` 分页不重不漏；
- 拒绝操作不产生副作用；
- 并发创建不同群各自成功。

## 11. 实施顺序

1. `CredentialVerifier` + AccountStore 实现 + GroupStore 接入；
2. `tests/matrix/types.ts`、`fixtures.ts`、`driver.ts`；
3. Account manifest + cases；
4. Group manifest + cases；
5. completeness gate；
6. probe 报告到 `tests/matrix/reports/`；
7. L2/L3 代表用例；
8. CLI 改成 subcommand + `--json`，再做命令矩阵；
9. 特殊不变量。

## 12. 已确定的决策

1. CLI 加 `--json`，并改成 subcommand 形式；
2. probe 报告放在 `tests/matrix/reports/`；
3. 矩阵覆盖每个 path，每个 path 都要有全部 10 个 action；
4. 账号校验用 kernel 级 `CredentialVerifier`，GroupStore 不信任裸 `cred.uid`；
5. L1 全矩阵运行时间控制在 30 秒内。
