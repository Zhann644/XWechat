# AccountStore 数据模型（草案）

> 状态：已实现（2026-12-04）。
> 伪代码格式：[pseudocode.md](pseudocode.md)
> 账户伪代码：[account.pseudo.md](account.pseudo.md)
> 原始伪代码保存在 `account.pseudo.md` 第 1 节。
> store 动作在伪代码里统一写成 `fn <action> on <path> (params)`，见 `pseudocode.md` 第 2.5 节。

前提：不是生产环境，旧库直接删掉重建，该删的删。

---

## 1. 已确认的决定

| 问题                  | 决定                                                                      |
| --------------------- | ------------------------------------------------------------------------- |
| 旧库                  | **旧 `state(id, data)` 丢弃**；旧的 token 表不再使用；不做迁移            |
| `Database` 落库       | 每个 `AccountEntry` 一行：`uid` 主键 + `data` JSON；`data` 里也存一份 uid |
| token 存在哪          | 不建 tokensTable；每个 `AccountEntry.sessions` 自己存                     |
| token 存原文还是 hash | 库里只存 **SHA-256**；原文只给客户端                                      |
| expiresAt             | 需要，放在 `Session` 里，不放 Auth                                        |
| `Auth` 结构体         | 删除，不再有 `Auth { uid, token, guest, expiresAt }`                      |
| uid 来源              | **系统生成**，register 不再让客户端填 uid                                 |
| rename                | **删除**，uid 不再支持修改                                                |
| 认证操作的 uid/token  | 一律从 `Credential` 取，不从 write payload 读                             |
| 游客 continue         | 游客 entry 拒绝；`cred.uid` 可为空，由 token 反查账号                     |
| 游客断连              | gateway 自动调用 `/account/logout` 删除游客 token                         |
| `Account` 字段        | `nickname`、`email`、`passwordSalt`、`passwordHash`                       |
| `selfspace`           | 删除；`email` 直接挂 uid 下                                               |
| 改密码                | 保留 `/account/<uid>/password` 虚拟节点，写明文                           |
| continue 返回         | 写 `/account/continue` 续期；`uid` / `token` 子节点只读，不续期                  |

---

## 2. 模型

```text
Account = { nickname, email, passwordSalt, passwordHash }
Session = { tokenHash, expiresAt }
AccountEntry = { uid, profile: Account, sessions: Session[] }
Database = { empty: AccountEntry, accounts: AccountEntry[] }
UxidIndex = { uid, uxid }
Token = string
```

- `uid` 是唯一标识符，系统生成，不可改；
- `uxid` 是登录别名，不是 profile 字段；存在 `uxid_index`，默认空、非空唯一、>10 字符；
- `empty`：`uid === ''`，profile 全空，游客 token 放 `empty.sessions`；
- `empty` 不属于 `accounts`，不参与账号列表；
- `Session.tokenHash` 是 SHA-256；`expiresAt` 是绝对时间；
- 不构造 `Auth`；查询直接返回 `AccountEntry` / `Session`。

完整类型、函数和虚拟节点见 [account.pseudo.md](account.pseudo.md)。

---

## 3. 持久化

```sql
CREATE TABLE IF NOT EXISTS state (
  uid TEXT PRIMARY KEY,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS uxid_index (
  uid TEXT PRIMARY KEY,
  uxid TEXT NOT NULL UNIQUE
);
```

- 每行一个 `AccountEntry`：`uid` 是主键，`data` 是 `JSON.stringify(AccountEntry)`；
- `data` 里也存一份 uid；读写时校验主键和 data 里的 uid 一致；
- `uxid_index` 是 `uid ↔ uxid` 的查找表；uxid 唯一，空 uxid 不写入；
- profile JSON 不存 uxid；`readdir /account/<uid>` 也不返回 uxid；
- `empty` 也占一行，主键为 `''`；
- 没有 `accounts` / `sessions` / `tokens` 表；
- 旧 `state(id, data)` 直接丢掉；旧的 `accounts` / `sessions` / `guest_tokens` 不再使用；
- 读：`load()` 扫 `state`，把 `uid=''` 的行当 `empty`，其余进 `accounts`；
- 写：`load → 修改 → save`，`save` 在事务里重写所有行；
- 不追求生产级并发，单进程、整份读写即可。

---

## 4. 身份规则

### 4.1 认证操作只认 Credential

```text
Credential = { uid, token }
```

- `/account/token`：不需要身份；read 直接返回 token 文本；
- `/account/register`：`cred.uid` 必须为空，token 是游客 token；uid 由系统生成；write 只接收密码文本，不再接收 uxid；
- `/account/login`：目标只接受 uid，从 `cred.uid` 取；write 只接收密码文本；uxid 由客户端先查 `/account/uidof/<uxid>`；
- `/account/uidof/<uxid>`：read-only，返回当前 uxid 对应的 uid；用于客户端登录前解析；
- `/account/continue`：目录；write 空数据续期；读取 `uid` / `token` 子节点不续期；游客拒绝；`cred.uid` 可以为空，由 token 反查 uid；非空时必须和 token 所属 entry 一致；
- `/account/logout`：token 从 `cred.token` 取，游客/已登录都可以；
- `/account/verify`：只允许 `cred.uid === '0'` 的 gateway 内部身份打开 write；payload 是 `uid\0token`，校验客户端身份，成功返回 ok，失败 `invalid argument`。gateway 禁止客户端以 uid=0 连接，也禁止客户端访问该节点。

register 是唯一“uid 不是从 Credential 取”的地方：因为账号还不存在，uid 由系统生成。它也不会从 payload 里读 uid。uxid 是后续 profile 写入。

register 生成 uid 后客户端还不知道，所以 continue 允许 `cred.uid === ''`：store 用 token 找到 `AccountEntry` 并返回 uid。这里不限制“第一次”，token 本身不可猜即可；游客（empty entry）仍然拒绝。

login 的 `cred.uid` 只接受 uid；客户端如果拿到的是 uxid，先读 `/account/uidof/<uxid>` 换成 uid，再调 login。write 只传密码文本。

### 4.2 账号路径

- `/account/<uid>/...` 的 uid 是目标账号；
- 权限判断用 `cred.uid` 和 `cred.token` 解析出的身份；
- 公开字段（nickname）游客可读；私有字段只给本人。

### 4.3 没有 Auth

不返回 `{ uid, token, guest, expiresAt }` 这种聚合对象：

- `findEntry(db, tokenHash)` 找 entry；
- `findSession(entry, tokenHash)` 找 session；
- `isGuest(entry) === entry.uid === ''`；
- `expiresAt` 只在 `Session` 上。

---

## 5. 路径与权限

### 5.1 认证节点

| 路径                    | 读/写 | 谁能用      | 行为                                                      |
| ----------------------- | ----- | ----------- | --------------------------------------------------------- |
| `/account/token`         | read  | 任何人      | 发游客 token，写进 `empty.sessions`，返回 token 文本       |
| `/account/register`      | write | 游客        | 密码文本；系统生成 uid，游客 token 转正                     |
| `/account/login`         | write | 游客        | 密码文本；目标 uid 来自 `cred.uid`，游客 token 转正         |
| `/account/uidof/<uxid>`  | read  | 任何人      | 返回 uxid 对应的 uid，客户端登录前解析                      |
| `/account/continue`      | write | 已登录      | 空写入续期；read 目录，子节点 `uid` / `token`               |
| `/account/logout`        | write | 游客/已登录 | 删掉 `cred.token` 对应的 session                             |
| `/account/verify`        | write | uid=0       | `uid\0token` 校验客户端身份；失败 `invalid argument`        |

### 5.2 账号字段

| 路径                      | 读          | 写               |
| ------------------------- | ----------- | ---------------- |
| `/account`                | 游客/已登录 | 否（目录）       |
| `/account/<uid>`          | 游客/已登录 | 否（目录）       |
| `/account/<uid>/uxid`     | 公开        | 仅本人           |
| `/account/<uid>/nickname` | 公开        | 仅本人           |
| `/account/<uid>/email`    | 仅本人      | 仅本人           |
| `/account/<uid>/password` | 否          | 仅本人（写明文） |

- 没有 `board`、`selfspace`、`passwordHash`、`passwordSalt` 路径；
- `readdir /account` 返回所有 uid（不含 `empty`）；
- `readdir /account/<uid>` 返回 `['nickname', 'email']`；
- `uxid` 是虚拟节点，不出现在 readdir；
- `password` 是虚拟节点，不出现在 readdir；
- `rename` 始终拒绝；`mkdir` / `unlink` 也拒绝。

---

## 6. 生命周期

### 6.1 游客

1. `read /account/token`：生成 ULID 原文，hash 存 `empty.sessions`，返回 token 文本；
2. 同一 fd 再 read 返回同一个 token（原文只存在内存）；
3. 游客**不能 continue**；
4. 游客断连时，gateway 自动调用 `/account/logout` 删除 token；
5. 游客 token 也有 `expiresAt` 兜底，过期后按无效处理。

### 6.2 register

1. 用游客 token 打开，write 密码文本；
2. 校验游客 session 未过期、密码非空；
3. `uid = ulid()`；
4. 建 `AccountEntry`，profile 写 hash+salt；
5. 把游客 session 从 `empty.sessions` 移到新 entry，expiresAt 改成 `now + SESSION_TTL`；
6. 持久化。

### 6.3 login

1. 用游客 token 打开，write 密码文本；
2. 目标 uid 从 `cred.uid` 取；
3. 校验游客 session、目标账号、密码；
4. 把游客 session 移到目标 entry，更新 expiresAt；
5. 持久化。

### 6.4 continue

1. 游客 entry 拒绝；
2. 按 `cred.token` 找 entry；`cred.uid` 非空时必须和 entry.uid 一致；
3. `cred.uid` 可以为空，由 token 反查 uid；
4. 过期就删 session 并拒绝；
5. `write /account/continue` 刷新 expiresAt；
6. 读取 `/account/continue/uid`、`/account/continue/token` 不续期。

### 6.5 logout

1. 按 `cred.token` 找 entry；
2. 从该 entry 删除 session；
3. 持久化；
4. 游客和已登录都允许。

### 6.6 改密码

1. 仅本人，write `/account/<uid>/password` 明文；
2. 重新 scrypt，更新 `profile.passwordSalt` / `passwordHash`；
3. **不删 sessions**。

### 6.7 设置 uxid

1. 仅本人，write `/account/<uid>/uxid`；
2. 空字符串表示清除，不参与查找；
3. 非空时必须 > 10 字符、单个合法路径段，且不等于虚拟节点名、账号字段名、任何 uid 或别人的 uxid；
4. 更新 `profile.uxid`；`uxid_index` 在 save 时重建；
5. 不删 sessions。

### 6.8 rename / rmdir

- rename：不支持，直接 `permission denied`；
- rmdir：仅本人，`path` 必须等于 `cred.uid`，删整个 `AccountEntry`，sessions 随之消失。

---

## 7. Gateway

- 客户端帧仍然只有 `call`，`credential` 可选；
- gateway 捕获 `/account/token` 的 read，记住游客 `{ uid: '', token }`；
- gateway 捕获 `/account/continue/uid` 和 `/account/continue/token` 的 read，缓存 `{ uid, token }`；
- register/login 的 write 成功时标记 `promoted = true`；
- 断连时：
  - 如果还是游客、且 `promoted == false`，调用 `/account/logout` 删除游客 token；
  - 已登录 session 不自动删；
- 游客没有 continue，gateway 不会对游客调用 continue。

伪代码见 [account.pseudo.md](account.pseudo.md) 第 8 节。

---

## 8. 要删除的东西

- `Auth` 类型及 `guest` / `expiresAt` 聚合字段；
- 旧 `accounts` / `sessions` / `guest_tokens` 表；
- `created_at` / `last_seen`；
- `board`（已删）、`selfspace`；
- account 0 / `empty` 的哨兵行；
- `rename`、`mkdir`、`unlink` 的实现；
- 旧库迁移代码；
- 旧测试里的 0 / board / selfspace / rename 路径。

---

## 9. 实现选择

1. **TTL**：游客 10 分钟、登录 30 天，continue 滑动续期。
2. **token 节点返回**：token 文本，不返回 expiresAt。
3. **readdir**：`/account/<uid>` 列 `uxid`、`nickname`、`email`，`password` 不列。
4. **uxid**：默认空；非空唯一，>10 字符；`uxid_index(uxid PK, uid UNIQUE)` 负责登录查找。
5. **token fd 缓存**：同一 fd 多次 read 返回同一 token，用 `Map<Fd, token>`。
6. **uid 生成**：ULID。
7. **游客断连**：register/login 成功但还没 continue 时断连，`promoted` 已经为 true，因此不会自动 logout。

---

## 10. 落地记录

已按上面的顺序改完：`account.ts`、gateway、单测、端到端和 README。
