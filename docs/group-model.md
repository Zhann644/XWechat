# Group 模型

> 状态：已实现（GroupStore、消息库懒创建、gxid_index）。
> 依据：本轮讨论的选择。

## 1. 已确认的方向

| 问题     | 决定                                                                 |
| -------- | -------------------------------------------------------------------- |
| 范围     | 群 + 消息                                                            |
| 加群方式 | owner 直接加、邀请码、公开加入、申请审批，**全部支持**，由群设置控制 |
| 角色     | owner / admin / member，支持群主转让                                 |
| 可见性   | 放进群设置                                                           |
| 数据库   | **不和账户共库**，群单独组织                                         |
| 多群     | 物理上按群拆分，索引单独存                                           |

## 2. 数据模型

```ts
type Group = {
  gid: string; // 系统生成 ULID，唯一标识符，不可改
  gxid: string; // 辨识标识符，默认空；非空唯一
  name: string;
  owner: string; // uid
  visibility: 'private' | 'meta' | 'public';
};

type Member = {
  uid: string;
  role: 'owner' | 'admin' | 'member';
};

type Message = {
  mid: string; // 系统生成 ULID
  sender: string; // uid
  body: string;
};

type GroupSettings = {
  join: {
    ownerAdd: boolean;
    invite: boolean;
    publicJoin: boolean;
    apply: boolean;
  };
};
```

- 群主也在 members 里，role 为 `owner`；
- `gid` 是唯一标识符，所有操作/路径都用它；
- `gxid` 是辨识标识符，默认空；非空时唯一，不参与路径；
- `gxid → gid` 通过 `/group/gidof/<gxid>` 解析；客户端负责把用户输入解析成 gid，服务端除 gidof 外只认 gid；
- 没有 `createdAt` / `updatedAt` / `lastMessage` 这些派生字段；
- 消息顺序按 `mid`（ULID 时间有序）；
- `visibility` 和 `join` 都在 `index.db`：`visibility` 在 groups 行，`join` 在 settings 行。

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
  role TEXT NOT NULL,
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
  join: {
    ownerAdd: boolean; // owner/admin 直接加人
    invite: boolean; // 邀请码
    publicJoin: boolean; // 任何人直接加入
    apply: boolean; // 申请后审批
  };
};
```

默认：

```text
visibility = private
ownerAdd = true
invite = false
publicJoin = false
apply = false
```

四种方式互相独立，可以同时开。加群时按当前设置判断。

### 4.2 可见性

| 值        | 非成员能做什么                                   |
| --------- | ------------------------------------------------ |
| `private` | 看不到群，也看不到消息                           |
| `meta`    | 能看群名、群主；不能看成员列表和消息             |
| `public`  | 能看群名、群主、成员列表；**不能读消息**；不能写 |

### 4.3 角色

| 操作          | owner              | admin                    | member |
| ------------- | ------------------ | ------------------------ | ------ |
| 读群/消息     | 是                 | 是                       | 是     |
| 发消息        | 是                 | 是                       | 是     |
| 改名/改设置   | 是                 | 是                       | 否     |
| 加人/踢人     | 是                 | 是（不能动 owner/admin） | 否     |
| 创建/撤销邀请 | 是                 | 是                       | 否     |
| 审批申请      | 是                 | 是                       | 否     |
| 转让群主      | 是                 | 否                       | 否     |
| 解散群        | 是                 | 否                       | 否     |
| 退出群        | 否（先转让或解散） | 是                       | 是     |

- 群主转让：`write /group/<gid>/owner { uid }`；
- 目标必须是成员；
- 旧群主默认降为 `admin`；
- 一个群只有一个 `owner`。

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
4. 不需要 name/visibility/join 参数，默认 `name=''`、`visibility='private'`、join 默认值；
5. 同一个 fd 重复 read 返回同一个 gid；不同 fd 各自创建不同的群；
6. 客户端拿到 gid 后，再 `write /group/<gid>/name`、`/settings` 等。

### 5.2 群内

| 路径                              | 读                    | 写                                   |
| --------------------------------- | --------------------- | ------------------------------------ |
| `/group/gidof/<gxid>`             | 已登录                | 否；返回 gid                         |
| `/group/<gid>`                    | 目录                  | 否                                   |
| `/group/<gid>/name`               | 按 visibility         | owner/admin                          |
| `/group/<gid>/gxid`               | 按 visibility         | owner/admin                          |
| `/group/<gid>/owner`              | 按 visibility         | owner 转让                           |
| `/group/<gid>/settings`           | 成员                  | owner/admin                          |
| `/group/<gid>/members`            | 成员（public 也可见） | 否                                   |
| `/group/<gid>/members/<uid>`      | 成员                  | owner/admin 加人/改角色；unlink 移除 |
| `/group/<gid>/messages`           | 成员                  | 成员发消息                           |
| `/group/<gid>/messages/<mid>`     | 成员                  | 否                                   |
| `/group/<gid>/invites`            | owner/admin           | 创建邀请                             |
| `/group/<gid>/invites/<code>`     | owner/admin           | 读详情；unlink 撤销                  |
| `/group/<gid>/applications`       | owner/admin           | 否                                   |
| `/group/<gid>/applications/<uid>` | owner/admin           | 审批 `{ status }`                    |
| `/group/<gid>/apply`              | 否                    | 本人申请                             |
| `/group/<gid>/join`               | 否                    | 公开加入 / 邀请码加入                |
| `/group/<gid>/leave`              | 否                    | 本人退出                             |
| `/group/<gid>`                    | rmdir                 | owner 解散                           |

- 群 gid 不可改，`rename` 始终拒绝；
- `mkdir` 不使用，创建走 `/group/create` 的 read；
- `messages` 的 write payload：`{ body }`；
- 发消息后 store 生成 mid，write 后 read 可拿 `{ mid }`；创建群不再走 write/read。

## 6. 加群流程

### owner/admin 直接加

```text
write /group/<gid>/members/<uid> { role?: "admin" | "member" }
```

要求 `settings.join.ownerAdd = true`；owner 可加 admin/member，admin 只能加 member。

### 邀请码

```text
write /group/<gid>/invites { role?: "admin" | "member" } -> { code }
write /group/<gid>/join { code } -> 加入
```

- 邀请码**单次使用**，用过即删；
- 撤销：`unlink /group/<gid>/invites/<code>`。

### 公开加入

```text
write /group/<gid>/join {}
```

要求 `visibility = public` 或至少 `meta`，且 `settings.join.publicJoin = true`。

### 申请审批

```text
write /group/<gid>/apply {}
write /group/<gid>/applications/<uid> { status: "approved" | "rejected" }
```

- 申请人写 `/apply`，状态 `pending`；
- owner/admin 审批；`approved` 时写入 members。

## 7. 消息

- `write /group/<gid>/messages { body }`；
- mid 系统生成 ULID；
- sender 从 `Credential.uid` 取；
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

1. 群主转让后旧群主降为 `admin`。
2. 邀请码单次使用，加入后立即删除。
3. `public` 只公开群名/群主/成员列表，消息仍只给成员；`meta` 不公开成员列表。
4. 消息分页用 `readdir(fd, ReadDirOptions)`，按 mid 排序后 offset/limit。
5. 账号删除时清理 index 里的 members/applications，保留 groups 和消息。
6. 群辨识标识符叫 `gxid`，规则和 `uxid` 相同：默认空、>10 字符、唯一、不能和虚拟节点/已有 gid 重复。
