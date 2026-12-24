# Group 模型

> 状态：已实现资源文件 + 可变角色表；成员只能邀请兑换/申请通过；未加入者使用 nonMemberRole。
> 依据：本轮讨论的选择。

## 1. 已确认的方向

| 问题     | 决定                                                          |
| -------- | ------------------------------------------------------------- |
| 范围     | 群 + 消息                                                     |
| 加群方式 | 只能邀请或申请审批；**不能直接加人、没有公开加入**            |
| 角色     | 可变角色表；owner 锁定，admin/member/visitor 预设，可新增角色 |
| 未加入者 | 统一使用 `nonMemberRole`（默认 visitor）                      |
| 可见性   | 只有 private/public，仅表示是否出现在 discover                |
| 数据库   | **不和账户共库**，群单独组织                                  |
| 多群     | 物理上按群拆分，索引单独存                                    |

## 2. 数据模型

```ts
type Group = {
  gid: string; // 系统生成 ULID，唯一标识符，不可改
  gxid: string; // 辨识标识符，默认空；非空唯一
  name: string;
  owner: string; // uid
  visibility: 'private' | 'public';
};

type Member = {
  uid: string;
  role: RoleName; // 存在 members/<uid> 自身
};

type Message = {
  mid: string; // 系统生成 ULID
  sender: string; // uid
  body: string;
};

type GroupSettings = {
  visibility: 'private' | 'public';
  roles: Record<RoleName, Role>;
  memberRole: RoleName; // 申请通过后的默认成员角色
  nonMemberRole: RoleName; // 所有未加入者使用的角色
  formerOwnerRole: RoleName; // 转让后旧 owner 的角色
};
```

- 群主也在 members 里，role 为 `owner`；
- `members/<uid>` 自身存 `role`：读它返回角色，改它需要 `members.write`；
- `nonMemberRole` 是未加入者的统一角色，默认 `visitor`；
- `visibility` 只有 `private` / `public`，只控制 discover，不再控制字段读权限；
- 一个群只有 `owner` / `admin` / `member` 等成员角色，`visitor` 不是成员角色；
- `gid` 是唯一标识符，所有操作/路径都用它；
- `gxid` 是辨识标识符，默认空；非空时唯一，不参与路径；
- `gxid → gid` 通过 `/group/gidof/<gxid>` 解析；客户端负责把用户输入解析成 gid，服务端除 gidof 外只认 gid；
- 没有 `createdAt` / `updatedAt` / `lastMessage` 这些派生字段；
- 消息顺序按 `mid`（ULID 时间有序）；
- `visibility` 和 settings 都在 `index.db`。

## 3. 物理组织

群不放进 `data/accounts.db`。单独一个目录：

```text
data/
  accounts.db
  groups/
    index.db
    00/
      <gid>.db
    01/
      <gid>.db
    ...
    ff/
      <gid>.db
```

- 每个群一个消息库：`data/groups/<shard>/<gid>.db`，只在第一次发消息时创建；
- `shard` = `sha256(gid)` 的第一个字节，十六进制 `00`–`ff`，共 256 个目录；
- `data/groups/index.db` 是全局索引，负责 groups、members、settings、invites、applications、gid_index；
- 群创建只写 `index.db`，因此是一个 SQLite 事务；
- 消息库只放 messages，和创建解耦，懒创建。

### 3.1 索引库

```sql
CREATE TABLE groups (
  gid TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  owner TEXT NOT NULL,
  visibility TEXT NOT NULL
);

CREATE TABLE gid_index (
  gxid TEXT PRIMARY KEY,
  gid TEXT NOT NULL UNIQUE
);

CREATE TABLE members (
  gid TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (gid, uid)
);

CREATE INDEX members_uid ON members(uid);

CREATE TABLE settings (
  gid TEXT PRIMARY KEY,
  data TEXT NOT NULL
);

CREATE TABLE invites (
  gid TEXT NOT NULL,
  code TEXT NOT NULL,
  created_by TEXT NOT NULL,
  PRIMARY KEY (gid, code)
);

CREATE TABLE applications (
  gid TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY (gid, uid)
);
```

- “我的群”：`SELECT gid FROM members WHERE uid = ?`；
- “公开群”：`SELECT gid FROM groups WHERE visibility <> 'private'`；
- 辨识 gxid 查找：`SELECT gid FROM gid_index WHERE gxid = ?`；
- 空 gxid 不写入 `gid_index`。

### 3.2 消息库

```sql
CREATE TABLE messages (
  mid TEXT PRIMARY KEY,
  sender TEXT NOT NULL,
  body TEXT NOT NULL
);
```

- 每个群一个文件，第一次 `write /group/<gid>/messages` 时创建；
- 没有消息的群不产生消息文件；
- 创建群不依赖消息库，所以创建是单库事务；
- 解散群时删除 index 行，消息文件 best-effort 删除。

### 3.3 为什么不是一个库分表

- 一个群一个消息库：消息量、备份、删除都隔离；
- 256 个 hash 目录：避免单目录文件过多；
- index 单独：查“我的群”不需要打开所有消息库；
- 创建只写 index，因此没有跨库创建问题；
- 代价：index 会随群/成员增长，消息文件删除是 best-effort，可能留下 orphan。

## 4. 设置与角色

### 4.1 群设置

```ts
type GroupSettings = {
  visibility: 'private' | 'public';
  roles: Record<RoleName, Role>;
  memberRole: RoleName;
  nonMemberRole: RoleName;
  formerOwnerRole: RoleName;
};

type Role = {
  rank: number;
  permissions: Set<Permission>;
};
```

默认：

```text
visibility = private
roles = 预设 owner/admin/member/visitor
memberRole = member
nonMemberRole = visitor
formerOwnerRole = admin
```

- 没有 join 开关；能否创建邀请看 `invites.manage`，能否申请看 `applications.apply`；
- 默认 `visitor` 可以读群名和成员列表，但不能读消息、不能创建邀请、不能申请；
- 群主可以修改 `visitor` 权限，例如给它 `invites.manage`，让未加入者自己创建邀请再兑换。

### 4.2 可见性

| 值        | 含义                       |
| --------- | -------------------------- |
| `private` | 不出现在 `/group/discover` |
| `public`  | 出现在 `/group/discover`   |

- visibility 只表示可发现性，不直接控制字段读权限；
- 读群名、成员、消息由 `group.read` / `members.read` / `messages.read` 决定；
- 非成员也使用 `nonMemberRole` 的权限，所以 private 群如果知道 gid，仍可能被 `group.read` 读到；
- 没有 `meta`。

### 4.3 角色

角色表是 `settings.roles`，不再硬编码 `admin` / `member` 的权限。

- `owner` 整行锁定：权限固定、rank 固定 1000、不能删除、不能分配给其他成员；
- `admin` / `member` / `visitor` 是预设角色名，权限和 rank 可以修改，但不能 rename 或删除；
- `visitor` 是所有未加入者使用的 `nonMemberRole`，不是成员角色，不能分配给成员；
- 可以新增自定义角色；自定义角色可以 rename（同步成员和默认角色引用）和删除（必须未被成员或默认角色设置引用）；
- 所有权限判断都从 `settings.roles` 读，不再写 `if role === 'admin'`；
- 详细权限、rank、角色表写入规则见 [group-permissions.pseudo.md](group-permissions.pseudo.md)。

默认权限表：

| 权限                                | owner      | admin | member | visitor |
| ----------------------------------- | ---------- | ----- | ------ | ------- |
| `group.read` / 读群                 | 是         | 是    | 是     | 是      |
| `members.read` / 读成员             | 是         | 是    | 是     | 是      |
| `messages.read` / 读消息            | 是         | 是    | 是     | 否      |
| `messages.write` / 发消息           | 是         | 是    | 是     | 否      |
| `group.editName` / `group.editGxid` | 是         | 是    | 否     | 否      |
| `group.editSettings`                | 是         | 是    | 否     | 否      |
| `roles.manage`                      | 是         | 否    | 否     | 否      |
| `members.manage` / 移除成员         | 是         | 是    | 否     | 否      |
| `members.write` / 写别人角色        | 是         | 是    | 否     | 否      |
| `members.leave` / 退出              | 否（特殊） | 是    | 是     | 否      |
| `invites.manage`                    | 是         | 是    | 否     | 否      |
| `applications.apply` / 申请         | 否         | 否    | 否     | 否      |
| `applications.read`                 | 是         | 是    | 否     | 否      |
| `applications.manage` / 审批        | 是         | 是    | 否     | 否      |
| `owner.transfer` / 转让             | 是         | 否    | 否     | 否      |
| `group.dissolve` / 解散             | 是         | 否    | 否     | 否      |

- 默认 `admin` 和 owner 都没有“直接加人”的权限；加人只能靠邀请兑换或申请通过；
- 群主转让：`write /group/<gid>/owner { uid }`；
- 目标必须是成员；
- 旧群主默认降为 `formerOwnerRole`（预设 `admin`）；
- 一个群只有一个 `owner`；
- owner 不能被移除，包括 owner 自己 `unlink /members/<owner>`；owner 也不能直接退出。

## 5. 路径与动作

### 5.1 根和创建

| 路径              | 动作    | 说明                       |
| ----------------- | ------- | -------------------------- |
| `/group`          | readdir | 我加入的群                 |
| `/group/discover` | readdir | visibility != private 的群 |
| `/group/create`   | read    | 原子创建群，返回 `{ gid }` |

`read /group/create` 不是只读查询，而是一次创建动作：

1. 服务端生成 gid（ULID）；
2. 在 `index.db` 的同一个事务里插入 group、owner member、默认 settings；
3. COMMIT 成功后返回 `{ gid }`；
4. 不需要 name/visibility 参数，默认 `name=''`、`visibility='private'`、角色表用预设；
5. 同一个 fd 重复 read 返回同一个 gid；不同 fd 各自创建不同的群；
6. 客户端拿到 gid 后，再 `write /group/<gid>/name`、`/settings` 等。

### 5.2 群内

| 路径                              | 读                         | 写                                                                                |
| --------------------------------- | -------------------------- | --------------------------------------------------------------------------------- |
| `/group/gidof/<gxid>`             | 任何身份                   | 否；返回 gid                                                                      |
| `/group/<gid>`                    | 目录                       | `group.dissolve` 解散                                                             |
| `/group/<gid>/name`               | `group.read`               | `group.editName`                                                                  |
| `/group/<gid>/gxid`               | `group.read`               | `group.editGxid`                                                                  |
| `/group/<gid>/owner`              | `group.read`               | `owner.transfer`                                                                  |
| `/group/<gid>/settings`           | `group.readSettings`       | 子字段写；见 `settings` 字段                                                      |
| `/group/<gid>/members`            | `members.read`             | 否                                                                                |
| `/group/<gid>/members/<uid>`      | `members.read`             | 只能改已有成员角色：`members.write`；unlink 用 `members.leave` / `members.manage` |
| `/group/<gid>/messages`           | `messages.read`            | `messages.write`；服务端生成 mid，返回 mid 文本                                   |
| `/group/<gid>/messages/<mid>`     | `messages.read`            | 目录：body / sender / createdAt                                                   |
| `/group/<gid>/invites`            | `invites.manage`           | `invites.manage`；write 无返回值，read 同 fd 取 code 文本                         |
| `/group/<gid>/invites/<code>`     | `invites.manage`           | 目录：createdBy / expiresAt；非成员兑换；unlink 撤销                              |
| `/group/<gid>/applications`       | `applications.read`        | 否                                                                                |
| `/group/<gid>/applications/<uid>` | 本人 / `applications.read` | 本人申请用 `applications.apply`；审批用 `applications.manage`                     |

- **没有 `/apply`、`/join`、`/leave`**：
  - 申请 = `write /applications/<self>` 写 `pending`
  - 兑换邀请 = `write /invites/<code>` 空写入
  - 退出 = `unlink /members/<self>`
- **members 不能直接创建**：
  - `write /members/<uid>` 如果目标不是已有成员，一律 `not found`；
  - 成员只能由邀请兑换或申请审批通过产生；
  - 这样 owner/admin 也不能在别人不知情时直接把人拉进群；
- `members/<uid>` 的写权限：
  - `members.write` 且目标 rank 低于自己，可以改已有成员的角色；
  - 不能把角色改成 owner 或 `nonMemberRole`；
- `members/<uid>` 的 unlink：
  - `members.manage` 且目标 rank 低于自己可以移除；
  - 本人 `members.leave` 可以退出；
  - owner 不能被移除，owner 自己也不能 unlink 自己；
- `invites`：
  - `write /invites {}` 需要 `invites.manage`，write 无返回值；
  - 服务端生成 code，随后对同一个 fd `read` 得到 code 文本；
  - 邀请不带 role；兑换时统一使用 `settings.memberRole`，加入后再用 `members.write` 改角色；
  - `write /invites/<code> {}` 是非成员兑换邀请，持有 code 即可，write 无返回值；
  - 每个 invite 只能使用一次，兑换和删除同一事务；创建后 24 小时过期；
- `applications/<uid>`：
  - 非成员本人写 `pending` 需要 `applications.apply`；
  - `applications.manage` 写 `approved` / `rejected`；
  - `approved` 时按 `memberRole` 创建成员，然后删除申请；
  - `rejected` 直接删除申请；
  - 本人可以读自己的状态，也可以 unlink 撤回；
- 群 gid 不可改，`rename` 始终拒绝；
- `mkdir` 不使用，创建走 `/group/create` 的 read；
- `messages` 的 write 接收正文 bytes；write 无返回值，write 后对同一个 fd `read` 可拿 mid 文本；
- `invites` 的 write 为空；write 无返回值，write 后对同一个 fd `read` 可拿 code 文本。

### 5.3 为什么还有虚拟节点

只保留四个“无法用普通文件操作表达”的动作/视图：

| 节点                             | 原因                                                                        |
| -------------------------------- | --------------------------------------------------------------------------- |
| `/group/create`                  | 服务端生成 gid，且创建需要事务并返回 gid；`mkdir` 返回 void，路径也无法预知 |
| `/group/discover`                | 查询视图，不是资源；和“我加入的群”是两个不同 readdir                        |
| `/group/<gid>/messages` 的 write | mid 由服务端生成；客户端不能先写一个未知路径                                |
| `/group/<gid>/invites` 的 write  | code 由服务端生成；客户端不能先写一个未知路径                               |

除此之外都是资源文件：`name`、`gxid`、`owner`、`settings`、`members/<uid>`、`messages/<mid>`、`invites/<code>`、`applications/<uid>`。

完整节点清单见 [group-nodes.md](group-nodes.md)。

## 6. 加群流程

### 邀请码

```text
write /group/<gid>/invites {}                 # 需要 invites.manage；无返回值
read  /group/<gid>/invites                    # 同一个 fd，返回 { code }
write /group/<gid>/invites/<code> {}          # 持有 code 即可兑换；无返回值
```

- 创建邀请需要 `invites.manage`；owner/admin 预设拥有；
- 未加入者如果 `nonMemberRole` 有 `invites.manage`，也可以自己创建邀请；
- 邀请不带 role；兑换时统一按 `settings.memberRole` 加入，之后再用 `members.write` 改角色；
- 兑换不需要 `invites.manage`，持有 code 即可；
- **每个 invite 只能使用一次**；
- 撤销：`unlink /group/<gid>/invites/<code>`，需要 `invites.manage`。

### 申请审批

```text
write /group/<gid>/applications/<self> {}        # 需要 applications.apply
write /group/<gid>/applications/<uid> { status: "approved" | "rejected" }
```

- 申请人写自己的 `applications/<self>`，状态 `pending`；
- 申请人可以读自己的状态；
- 有 `applications.manage` 的角色审批；`approved` 时按 `settings.memberRole` 创建成员；
- 申请通过是创建成员的唯一另一条路径（另一条是邀请兑换）。

## 7. 消息

- `write /group/<gid>/messages { body }`，write 无返回值；
- `read /group/<gid>/messages` 同一个 fd 返回 `{ mid }`；
- mid 系统生成 ULID；
- `sender` 从 `Credential.uid` 取，存的是 uid，不是成员行 id；
- 成员退出不会删除消息；同一 uid 重新加入后仍能读回这些消息，归属不变；
- 读：`readdir /group/<gid>/messages` 返回 mid 列表，再逐条 read；
- `readdir` 接受独立的 `ReadDirOptions`，消息按 mid 排序后 `offset/limit` 分页；
- 不编辑、不撤回。

## 8. 一致性与清理

- 创建群：只写 `index.db`，一个事务插入 group + owner member + 默认 settings；成功后才返回 gid；
- 同一个 fd 的 create read 只创建一次，重复 read 返回同一 gid；
- 消息库懒创建：第一次发消息时才建 `data/groups/<shard>/<gid>.db`；
- 解散群：先删 index 行/成员/settings，再 best-effort 删消息文件；
- 消息文件可能留下 orphan，后续可扫描修复；
- 账号删除：清理 index 里的 members/applications，**保留 groups 和消息**；群主删除后群主字段保留，后续可做转移/清理。
- kernel 不直接对外，gateway 是唯一入口；gateway 在访问群节点前用 `/account/verify` 校验账号 token。GroupStore 只从 `Credential.uid` 取 owner/member，不重复实现 token 校验。
- index 的 `groups.path` 和实际 hash 目录不一致时以 hash 计算为准，index 只做校验。

## 9. 实现选择

1. 群主转让后旧群主降为 `settings.formerOwnerRole`（预设 `admin`）。
2. 邀请码单次使用，兑换后立即删除。
3. `public` 只表示出现在 discover；`private` 不出现；没有 `meta`；字段访问由角色权限决定。
4. 消息分页用 `readdir(fd, ReadDirOptions)`，按 mid 排序后 offset/limit。
5. 账号删除时清理 index 里的 members/applications，保留 groups 和消息。
6. 群辨识标识符叫 `gxid`，规则和 `uxid` 相同：默认空、>10 字符、唯一、不能和虚拟节点/已有 gid 重复。
7. 不再使用 `/apply`、`/join`、`/leave`：申请 = `applications/<self>` 写，兑换邀请 = `invites/<code>` 写，退出 = `members/<self>` unlink。
8. mid 和邀请码都由服务端生成，因此保留 `write /messages` 和 `write /invites` 两个动作端点；其余群内操作全部走资源文件。
9. 角色表是 `settings.roles`；owner 行锁定，admin/member/visitor 是预设但可改，可以新增角色；权限判断全部查表。
10. `nonMemberRole` 是所有未加入者的角色；未加入者也能拥有 `invites.manage`、`applications.apply` 等权限。
11. `members` 不能直接创建；成员只能由邀请兑换或申请通过产生，owner/admin 也不能直接拉人。
