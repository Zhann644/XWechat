# Group 权限模型伪代码

> 目标：角色权限表成为 `settings` 的一部分；`owner` 行锁定；`admin` / `member` / `visitor` 是预设但可改；可以新增角色。所有群权限判断都从这张表读取，不硬编码角色名。

## 0. 职责隔离

```text
Store 方法：
  1. 解析 path / payload
  2. policy.authorizeXxx(actor, ...) 只做权限校验，产出 Plan
  3. 失败直接返回
  4. domain.applyXxx(plan) 执行，不再看 actor / role / 权限

policy：
  - 只读 settings.roles、member.role、group.owner、visibility
  - 只产出 Plan 或 permission denied
  - 不写 DB，不生成 code/mid

domain：
  - 假定已经授权
  - 不调用 can()、不读角色权限
  - 只执行 Plan：成员增删改、写消息、写邀请、改设置
```

## 1. 数据模型

```text
Permission =
  "group.read"
  "group.editName"
  "group.editGxid"
  "group.readSettings"
  "group.editSettings"
  "group.dissolve"
  "members.read"
  "members.manage"      # 移除已有成员
  "members.write"       # 改已有成员的角色
  "members.leave"
  "messages.read"
  "messages.write"
  "invites.manage"      # 创建/读/撤销邀请
  "applications.apply"  # 申请人创建自己的申请
  "applications.read"
  "applications.manage"
  "owner.transfer"
  "roles.manage"

RoleName = string

Role = {
  rank: int,
  permissions: Set<Permission>
}

GroupSettings = {
  visibility: "private" | "public"   # 只决定是否出现在 discover
  roles: Map<RoleName, Role>         # 包含 owner 行
  memberRole: RoleName               # 申请通过/默认成员角色，默认 "member"
  nonMemberRole: RoleName            # 所有未加入成员使用的角色，默认 "visitor"
  formerOwnerRole: RoleName          # 转让后旧 owner 的角色，默认 "admin"
}

Member = {
  uid: string
  role: RoleName   # 存在 members/<uid> 自身；读 members/<uid> 返回 role
}
```

## 2. 预设

```text
ALL = 所有 Permission

PRESETS = {
  owner: {
    rank: 1000,
    permissions: ALL
  },
  admin: {
    rank: 100,
    permissions: {
      group.read, group.editName, group.editGxid,
      group.readSettings, group.editSettings,
      members.read, members.manage, members.write, members.leave,
      messages.read, messages.write,
      invites.manage,
      applications.read, applications.manage
    }
  },
  member: {
    rank: 10,
    permissions: {
      group.read, group.readSettings,
      members.read, members.leave,
      messages.read, messages.write
    }
  },
  visitor: {
    rank: 0,
    permissions: {
      group.read, members.read
    }
  }
}

DEFAULT_SETTINGS = {
  visibility: "private",
  roles: PRESETS,
  memberRole: "member",
  nonMemberRole: "visitor",
  formerOwnerRole: "admin"
}
```

- `owner` 行锁定：不能改、不能删、不能分配给成员。
- `admin` / `member` / `visitor` 名字保留，权限和 rank 可改，不能 rename 或删除。
- 可以新增自定义角色；自定义角色可以 rename 和删除。
- `visitor` 是所有没有加入群的人使用的角色，不是成员角色，不能分配给成员。
- `visibility` 只有 `private` / `public`，只表示可发现性：
  - `public` 出现在 `/group/discover`；
  - `private` 不出现；
  - 能否读字段、成员、消息由角色权限决定，不由 visibility 决定。

## 3. 角色表校验

以下函数只改内存 draft，不写 DB；domain 负责持久化。

```text
fn updateRole(actor, draft, name, next):
  require can(actor, "roles.manage")
  require name != "owner"
  require draft.roles[name] exists

  if actor.uid != group.owner:
    require draft.roles[name].rank < actorRank(actor)
    require next.rank < actorRank(actor)
    require next.permissions ⊆ permissionsOf(actor)

  require 0 <= next.rank < 1000
  require rank is unique
  require next.permissions ⊆ ALL
  draft.roles[name] = next

fn addRole(actor, draft, name, rank, permissions):
  require can(actor, "roles.manage")
  require name != "owner"
  require name not exists
  require name valid
  require rank unique
  require 0 <= rank < 1000
  require permissions ⊆ ALL

  if actor.uid != group.owner:
    require rank < actorRank(actor)
    require permissions ⊆ permissionsOf(actor)

  draft.roles[name] = { rank, permissions }

fn renameRole(actor, draft, name, nextName):
  require can(actor, "roles.manage")
  require name != "owner"
  require name in ("admin", "member", "visitor") == false
  require draft.roles[name] exists
  require nextName valid
  require nextName not exists

  if actor.uid != group.owner:
    require draft.roles[name].rank < actorRank(actor)
    require draft.roles[name].permissions ⊆ permissionsOf(actor)

  move role definition to nextName
  update member.role and memberRole/nonMemberRole/formerOwnerRole references

fn deleteRole(actor, draft, name):
  require can(actor, "roles.manage")
  require name != "owner"
  require name in ("admin", "member", "visitor") == false
  require draft.roles[name] exists
  require no member uses name
  require memberRole != name
  require nonMemberRole != name
  require formerOwnerRole != name

  if actor.uid != group.owner:
    require draft.roles[name].rank < actorRank(actor)
    require draft.roles[name].permissions ⊆ permissionsOf(actor)

  delete draft.roles[name]
```

- 非 owner 只能改 rank 更低的角色，不能给自己加权限。
- `roles.manage` 默认只有 owner 有。
- `owner` / `admin` / `member` / `visitor` 身份锁定，不能 rename/delete。
- 自定义角色 rename 必须同步成员记录和三个默认角色设置引用。
- 自定义角色删除前必须确认没有成员或三个默认角色设置引用它。

## 4. 权限解析

```text
fn isMember(uid):
  return memberRoleOf(uid) != none

fn actorRole(actor):
  role = memberRoleOf(actor.uid)
  if role != none: return role
  return settings.nonMemberRole

fn actorRank(actor):
  role = actorRole(actor)
  def = settings.roles[role]
  return def == none ? 0 : def.rank

fn permissionsOf(actor):
  if actor.uid == group.owner:
    return settings.roles["owner"].permissions   # ALL
  role = actorRole(actor)
  def = settings.roles[role]
  return def == none ? {} : def.permissions

fn can(actor, permission):
  if actor.uid == group.owner: return true
  return permission in permissionsOf(actor)
```

注意：非成员也通过 `nonMemberRole` 获得 `group.read`、`members.read`、`invites.manage` 等权限。

## 5. 成员

```text
fn canAssignRole(actor, roleName):
  # 改已有成员角色 / 设置 memberRole；邀请和申请默认 memberRole 不走这里
  if roleName == "owner": return false
  if roleName == settings.nonMemberRole: return false
  def = settings.roles[roleName]
  if def == none: return false
  if actor.uid == group.owner: return true
  require can(actor, "members.write")
  return def.rank < actorRank(actor)
```

**members 不能直接创建。** 成员只能由两条路径产生：

1. 兑换邀请：`write /invites/<code>`；
2. 申请通过：domain 审批时创建。

`write /members/<uid>` 只能修改**已经存在**的成员角色：

```text
fn policy.authorizeMemberWrite(actor, targetUid, payload) -> Plan | error:
  require memberRoleOf(targetUid) != none
  require targetUid != group.owner

  role = payload.role
  require role != none
  require role exists
  require role != "owner"
  require role != settings.nonMemberRole
  require can(actor, "members.write")
  require canAssignRole(actor, role)

  targetRole = memberRoleOf(targetUid)
  if actor.uid != group.owner:
    require settings.roles[targetRole].rank < actorRank(actor)

  return { action: "set-role", role }

fn domain.applyMemberWrite(gid, targetUid, plan):
  if plan.action == "set-role":
    setMemberRole(gid, targetUid, plan.role)
    return ok()
  return error("invalid plan")
```

删除成员：

```text
fn policy.authorizeMemberUnlink(actor, targetUid) -> Plan | error:
  if targetUid == group.owner:
    return error("permission denied")

  if actor.uid == targetUid:
    require can(actor, "members.leave")
    return { action: "leave" }

  require can(actor, "members.manage")
  targetRole = memberRoleOf(targetUid)
  require targetRole != none
  if actor.uid != group.owner:
    require settings.roles[targetRole].rank < actorRank(actor)
  return { action: "remove" }

fn domain.applyMemberUnlink(gid, targetUid, plan):
  if plan.action == "leave" or plan.action == "remove":
    deleteMember(gid, targetUid)
    return ok()
  return error("invalid plan")
```

- owner 不能被 unlink，也不能 leave。
- 没有 `members.manage` 的 add 语义；加人只能走邀请/申请。
- `members/<uid>` 自身存 role，读出来就是角色。

## 6. 邀请

**所有 write 都没有返回值，统一返回 `StoreResult<void>`。** 需要服务端生成的 code/mid 时，write 后对同一个 fd 执行 read。

### 创建

```text
fn policy.authorizeInviteCreate(actor) -> Plan | error:
  require can(actor, "invites.manage")
  return { action: "create" }

fn Store.writeInvites(fd, actor):
  plan = policy.authorizeInviteCreate(actor)
  if plan is error: return plan

  code = domain.createInvite(gid, actor.uid)   # 服务端生成 code
  pendingInvites[fd] = code
  return ok()                                  # 没有返回值

fn Store.readInvites(fd):
  code = pendingInvites[fd]
  if code == none: return error("is a directory")
  return { code }
```

- 邀请不带 role；
- 兑换时统一使用 `settings.memberRole`；
- 需要别的角色时，加入后再用 `members.write` 改。

### 兑换

```text
fn policy.authorizeInviteRedeem(actor, code) -> Plan | error:
  require memberRoleOf(actor.uid) == none   # 已经是成员不能再兑换
  invite = findInvite(code)
  require invite != none
  return { action: "redeem", code }

fn domain.applyInviteRedeem(gid, actorUid, plan):
  # 单次使用：加成员和删邀请必须在同一事务
  addMember(gid, actorUid, settings.memberRole)
  deleteInvite(gid, plan.code)
  return ok()
```

- **每个 invite 只能使用一次**；兑换事务里先检查再删除，重复兑换失败。
- `write /invites/<code> {}` 是兑换，返回 void，不需要 read。
- `unlink /invites/<code>` 是撤销，要求 `invites.manage`。
- `read /invites/<code>` 是查看详情，要求 `invites.manage`。
- 兑换不需要 `invites.manage`，只需要持有 code；code 本身就是凭证。
- 非成员可以创建邀请的前提是 `nonMemberRole` 有 `invites.manage`。

## 7. 申请

```text
fn policy.authorizeApplicationWrite(actor, targetUid, payload) -> Plan | error:
  if actor.uid == targetUid:
    require memberRoleOf(targetUid) == none
    require can(actor, "applications.apply")
    require payload is empty or payload.status == "pending"
    return { action: "apply", status: "pending" }

  require can(actor, "applications.manage")
  require payload.status in {"approved", "rejected"}
  if payload.status == "approved":
    require memberRoleOf(targetUid) == none
    require canAssignRole(actor, settings.memberRole)
  return { action: "review", status: payload.status }

fn domain.applyApplicationWrite(gid, targetUid, plan):
  if plan.action == "apply":
    upsertApplication(gid, targetUid, "pending")
    return ok()
  upsertApplication(gid, targetUid, plan.status)
  if plan.status == "approved":
    addMember(gid, targetUid, settings.memberRole)
  return ok()
```

- 申请通过时创建成员；这是 members 不能直接创建的另一个例外。
- 申请人可以读自己的申请：
  - 本人：直接读；
  - 其他人：需要 `applications.read`。

## 8. 消息

```text
fn policy.authorizeMessageWrite(actor, payload) -> Plan | error:
  require can(actor, "messages.write")
  require payload.body is string
  return { body: payload.body }

fn Store.writeMessages(fd, actor):
  plan = policy.authorizeMessageWrite(actor, payload)
  if plan is error: return plan

  mid = domain.createMessage(gid, actor.uid, plan.body)  # 服务端生成 mid
  pendingMessages[fd] = mid
  return ok()                                           # 没有返回值

fn Store.readMessages(fd):
  mid = pendingMessages[fd]
  if mid == none: return error("is a directory")
  return { mid }
```

- `sender` 永远写 uid，不依赖成员行 id。
- 成员退出/重新加入不影响已有消息归属；同一 uid 重新加入后仍能读回。
- 读消息要求 `messages.read`。

## 9. 群字段、设置、可发现性

```text
fn readName(actor): require can(actor, "group.read")
fn readGxid(actor): require can(actor, "group.read")
fn readOwner(actor): require can(actor, "group.read")

fn writeName(actor): require can(actor, "group.editName")
fn writeGxid(actor): require can(actor, "group.editGxid")

fn readSettings(actor): require can(actor, "group.readSettings")

fn policy.authorizeSettingsWrite(actor, payload) -> SettingsPlan | error:
  plan = deepCopy(settings)

  if payload.visibility:
    require can(actor, "group.editSettings")
    plan.visibility = payload.visibility

  if payload.roles or payload.memberRole or payload.nonMemberRole or payload.formerOwnerRole:
    require can(actor, "roles.manage")
    validateRoleTable(actor, plan, payload)

  return plan

fn domain.applySettingsWrite(gid, plan):
  writeSettings(gid, plan)
  return ok()
```

角色表校验：

```text
fn validateRoleTable(actor, plan, payload):
  if payload.roles and payload.roles["owner"] changed:
    return error("permission denied")

  for name, next in payload.roles:
    if name == "owner": continue
    if plan.roles[name] exists:
      updateRole(actor, plan, name, next)
    else:
      addRole(actor, plan, name, next.rank, next.permissions)

  if payload.memberRole changed:
    require payload.memberRole != "owner"
    require plan.roles[payload.memberRole] exists
    require payload.memberRole != plan.nonMemberRole
    require canAssignRole(actor, payload.memberRole)

  if payload.nonMemberRole changed:
    require payload.nonMemberRole != "owner"
    require plan.roles[payload.nonMemberRole] exists
    require payload.nonMemberRole != plan.memberRole
    require no member currently has payload.nonMemberRole
    require actor.uid == group.owner

  if payload.formerOwnerRole changed:
    require payload.formerOwnerRole != "owner"
    require plan.roles[payload.formerOwnerRole] exists
    require payload.formerOwnerRole != plan.nonMemberRole
    require actor.uid == group.owner
```

### 可发现性

```text
fn discoverGroups(actor):
  # private 永远不出现；public 出现
  return groups where visibility == "public"
```

- `discover` 只返回 public 群的 gid；
- 字段是否可读由 `group.read` / `members.read` 决定，和 visibility 无关；
- `private` 表示不可发现，不表示完全不可访问；
- 没有 `meta`。

## 10. 退出 / 解散 / 转让

```text
fn policy.authorizeDissolve(actor):
  require can(actor, "group.dissolve")
  return { action: "dissolve" }

fn domain.applyDissolve(gid):
  deleteGroup(gid)
  return ok()

fn policy.authorizeTransferOwner(actor, targetUid) -> Plan | error:
  require can(actor, "owner.transfer")
  require targetUid != actor.uid
  require memberRoleOf(targetUid) != none
  require settings.formerOwnerRole exists
  require settings.formerOwnerRole != "owner"
  require settings.formerOwnerRole != settings.nonMemberRole
  return { target: targetUid, formerRole: settings.formerOwnerRole }

fn domain.applyTransferOwner(gid, actorUid, plan):
  setMemberRole(gid, plan.target, "owner")
  setMemberRole(gid, actorUid, plan.formerRole)
  setGroupOwner(gid, plan.target)
  return ok()
```

退出复用 `unlink members/<self>`，owner 特殊拒绝。

## 11. 旧数据迁移

```text
fn ensureSettings(settings):
  if settings.roles == none:
    settings.roles = PRESETS
    settings.memberRole = "member"
    settings.nonMemberRole = "visitor"
    settings.formerOwnerRole = "admin"

  settings.roles["owner"] = {
    rank: 1000,
    permissions: ALL
  }

  if settings.visibility == "meta":
    settings.visibility = "public"

  for member in members:
    if member.role not in settings.roles:
      member.role = settings.memberRole
```

## 12. 关键约束

- `owner` 行不可改、不可删、不可分配；
- owner 不能被移除，不能直接 leave；
- owner 转让后旧 owner 落到 `formerOwnerRole`；
- `members` 不能直接创建：
  - 邀请兑换 `write /invites/<code>`；
  - 申请通过 domain 创建成员；
- 每个 invite 只能使用一次，兑换和删除在同一事务；
- `members.write` 只改已有成员角色；
- `members.manage` 只移除已有成员；
- 没有直接加人接口；
- 非成员统一使用 `nonMemberRole`；
- visibility 只有 `private` / `public`，只控制 discover；
- `admin` / `member` / `visitor` 名字保留，可改权限/rank，不能删；
- 角色 rank 唯一；非 owner 不能授予自己没有的权限；
- 邀请 role 和成员 role 不能是 owner / nonMemberRole；
- `sender` 和成员记录都用 uid，不依赖成员行 id。
