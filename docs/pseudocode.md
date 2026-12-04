# 伪代码格式

放在 `docs/` 下，用同一套写法描述模型、函数和虚拟节点。目标是比散文更紧凑、比代码更容易改。

## 1. 类型

```text
# 结构体
Account = { nickname: str, email: str, passwordSalt: str, passwordHash: str }

# 联合类型
Node = Root | Auth(name) | AccountDir(uid) | Field(uid, field)

# 枚举/字面量
AuthName = "token" | "register" | "login" | "continue" | "logout"

# 数组
sessions: Session[]
```

基础类型：`str`、`int`、`bool`、`bytes`、`any`、`none`、`Result<T>`。

## 2. 函数

```text
fn findAccount(db: Database, uid: str) -> AccountEntry | none:
    for account in db.accounts:
        if account.uid == uid:
            return account
    return none

AccountEntry.moveSession(from, to, tokenHash, expiresAt) -> void:
    ...
```

- `fn` 是自由函数，`Type.method` 是方法；
- 参数写成 `name: Type`；
- 返回 `Result<T>` 表示可能失败，`T | none` 表示可能没有；
- 缩进 4 空格，不用花括号。

## 2.5 Store action

store 的动作统一写成：

```text
fn <action> on <path> (params) -> Result<T>:
    ...
```

- `<action>`：`open` / `read` / `write` / `readdir` / `getattr` / `rename` / `unlink` / `mkdir` / `rmdir` / `close`；
- `<path>`：相对 store 根节点的虚拟路径，`<uid>` 是占位符；
- `open` / `getattr` / `rename` / `rmdir` 直接按 path 参数匹配；
- `read` / `write` / `readdir` / `close` 的参数是 fd，`on` 写 fd 解析出的节点路径；
- 精确路径（如 `/account/token`）优先于 `<uid>` 模式；
- 同一个 action 可以按节点分别写多个 `fn`，这也就是虚拟节点的定义方式。

示例：

```text
fn open on /account/token (cred: Credential, options: Options) -> Result<Fd>:
    require options.read and not options.write, "permission denied"
    return Ok(Fd { path: ["token"], cred, options, pending: none })
```

---

## 3. 语句

```text
x = expr
db = load()

if cond:
    ...
else if cond:
    ...
else:
    ...

for item in items:
    ...

match node:
    case Root:
        ...
    case Field(uid, field):
        ...

return Ok(value)
return Err("reason")
return none

require cond, "reason"     # 不满足就 return Err("reason")
require x != none          # 只写条件时，错误信息默认 "invalid state"
```

- `#` 是注释；
- `Ok` / `Err` 只用于 `Result`；
- `require` 只用于前置条件，不写复杂分支；
- `[]` 是列表，`{ k: v }` 是结构体/映射；
- `json(x)` 表示序列化/反序列化，具体方向看上下文。

## 4. 约定

- `cred: Credential = { uid: str, token: str }`；
- 认证操作的 uid/token 一律从 `cred` 取，不从 write 的 payload 里读；
- `db: Database` 是内存里的整份数据；
- `path` 是相对 store 的路径段列表，挂载前缀已经被 kernel 去掉；
- `fd` 至少包含 `node`、`cred`、`options`，虚拟节点可以额外挂 `pending`；
- `now()` 是当前毫秒时间戳；
- `sha256`、`ulid`、`scrypt` 是库函数；
- 错误信息用短英文串，和现有 `StoreResult.error` 保持一致。

## 5. 示例

```text
fn issueGuestToken() -> { token: Token, expiresAt: int }:
    db = load()
    raw = ulid()
    expiresAt = now() + GUEST_TTL
    db.empty.sessions.push(Session {
        tokenHash: sha256(raw),
        expiresAt
    })
    save(db)
    return { token: raw, expiresAt }
```
