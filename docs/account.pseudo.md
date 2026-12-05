# AccountStore 伪代码

> 格式说明见 [pseudocode.md](pseudocode.md)。
> 这是设计稿，不是最终代码。

## 1. 原始伪代码（保持原样）

```text
Account:
  nickname,
  email,
  passwordSalt,
  passwordHash,

Token = string

AccountEntry:
  uid,
  profile: Account,
  sessions: Token[],

Database:
  empty: AccountEntry,
  accounts: AccountEntry[] = [],
```

## 2. 扩展后的类型

```text
Account = {
    uxid: str,           # 辨识标识符；默认空，非空唯一，>10 字符
    nickname: str,
    email: str,
    passwordSalt: str,   # base64
    passwordHash: str    # base64
}

# 原始伪代码是 sessions: Token[]；为了把 expiresAt 挂在每个 token 上，
# 这里扩成 Session[]。Token 原文仍然不落库。
Session = {
    tokenHash: str,      # sha256(Token)，hex
    expiresAt: int       # epoch ms
}

AccountEntry = {
    uid: str,
    profile: Account,
    sessions: Session[]
}

Database = {
    empty: AccountEntry,
    accounts: AccountEntry[]
}

Token = str
Fd = { path: str[], cred: Credential, options: Options, pending: any }
Options = { read: bool, write: bool }
Stat = { type: "d" | "f", size: int }
AuthName = "token" | "register" | "login" | "continue" | "logout" | "verify"
```

## 3. 常量

```text
GUEST_TTL   = 10 * 60 * 1000          # 游客 session 的兜底过期时间
SESSION_TTL = 30 * 24 * 60 * 60 * 1000
RESERVED    = { "token", "register", "login", "continue", "logout", "verify", "uidof" }
ACCOUNT_FIELDS = { "uxid", "nickname", "email", "password" }
UXID_MIN    = 11                       # 必须大于 10 个字符
```

## 4. 存储

```text
# 旧库直接删掉重建：旧的 state(id, data) 丢掉，新建 state(uid, data)；
# 旧的 accounts / sessions / guest_tokens 不再使用。
DB = sqlite("data/accounts.db")

fn load() -> Database:
    rows = DB.query("select uid, data from state")
    empty = emptyEntry()
    accounts = []
    for row in rows:
        entry = json.parse(row.data)
        if entry.uid != row.uid:
            continue
        if entry.uid == "":
            empty = entry
        else:
            accounts.push(entry)
    return Database { empty, accounts }

fn save(db: Database):
    DB.exec("delete from state")
    for entry in [db.empty] + db.accounts:
        DB.exec(
            "insert into state (uid, data) values (?, ?)",
            entry.uid,
            json.stringify(entry)
        )
    # uxid_index: 空 uxid 不写
    DB.exec("delete from uxid_index")
    for account in db.accounts:
        if account.profile.uxid != "":
            DB.exec(
                "insert into uxid_index (uxid, uid) values (?, ?)",
                account.profile.uxid,
                account.uid
            )

fn emptyEntry() -> AccountEntry:
    return AccountEntry {
        uid: "",
        profile: Account {
            uxid: "",
            nickname: "",
            email: "",
            passwordSalt: "",
            passwordHash: ""
        },
        sessions: []
    }
```

## 5. 查询

```text
fn findSession(entry: AccountEntry, tokenHash: str) -> Session | none:
    for session in entry.sessions:
        if session.tokenHash == tokenHash:
            return session
    return none

fn findEntry(db: Database, tokenHash: str) -> AccountEntry | none:
    if findSession(db.empty, tokenHash) != none:
        return db.empty
    for account in db.accounts:
        if findSession(account, tokenHash) != none:
            return account
    return none

fn findAccount(db: Database, uid: str) -> AccountEntry | none:
    for account in db.accounts:
        if account.uid == uid:
            return account
    return none

fn validUxid(uxid: str) -> bool:
    return (
        len(uxid) >= UXID_MIN
        and uxid is a single valid path segment
        and uxid not in RESERVED
        and uxid not in ACCOUNT_FIELDS
    )

# 登录标识只接受 uid；uxid → uid 由客户端先读 /account/uidof/<uxid>。
fn resolveLogin(identifier: str) -> str | none:
    account = findAccount(load(), identifier)
    return account.uid if account != none else none

fn uidOf(uxid: str) -> str | none:
    if uxid == "":
        return none
    row = DB.query("select uid from uxid_index where uxid = ?", uxid)
    return row.uid if row != none else none

fn isGuest(entry: AccountEntry) -> bool:
    return entry.uid == ""

fn expired(session: Session) -> bool:
    return session.expiresAt <= now()

fn removeSession(entry: AccountEntry, tokenHash: str):
    entry.sessions = [
        session for session in entry.sessions
        if session.tokenHash != tokenHash
    ]

# cred.uid 必须和 token 指向的 entry 一致；游客就是 uid == ""。
fn identityOf(cred: Credential) -> AccountEntry | none:
    db = load()
    tokenHash = sha256(cred.token)
    entry = findEntry(db, tokenHash)
    if entry == none:
        return none
    if entry.uid != cred.uid:
        return none
    session = findSession(entry, tokenHash)
    if session == none:
        return none
    if expired(session):
        removeSession(entry, tokenHash)
        save(db)
        return none
    return entry

# register/login 专用：token 必须是 empty 里的游客 session。
# register 会额外要求 cred.uid == ""；login 则要求 cred.uid 是目标账号。
fn guestSession(cred: Credential) -> Session | none:
    return findSession(load().empty, sha256(cred.token))

# /account/verify：只给 gateway 内部 uid=0 调用。
# payload = { uid, token }；身份无效统一 invalid argument。
fn verifyPayload(data: bytes) -> Result:
    payload = json.parse(data)
    if payload == none:
        return error("invalid argument")
    uid = payload.uid
    token = payload.token
    if typeof(uid) != "string" or typeof(token) != "string":
        return error("invalid argument")
    if uid == "0":
        return error("invalid argument")
    if identityOf(Credential(uid, token)) == none:
        return error("invalid argument")
    return ok()
```

## 6. 认证操作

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

# 同一 fd 多次 read 返回同一个 token；原文不落库，所以只能挂内存。
fn readToken(fd: Fd) -> Result<bytes>:
    if fd.pending == none:
        fd.pending = issueGuestToken()
    return Ok(json(fd.pending))

# register 不接收 uid，uid 由系统生成；uxid 可选。
fn register(cred: Credential, password: str, uxid: str = "") -> Result<void>:
    require cred.uid == "", "permission denied"
    require password != "", "invalid argument"
    require uxid == "" or validUxid(uxid), "invalid argument"

    db = load()
    guest = findSession(db.empty, sha256(cred.token))
    require guest != none and not expired(guest), "permission denied"

    uid = ulid()
    require findAccount(db, uid) == none, "already exists"
    require uxid == "" or findAccount(db, uxid) == none, "already exists"
    require uxid == "" or DB.query(
        "select uid from uxid_index where uxid = ?", uxid
    ) == none, "already exists"

    salt, hash = scrypt(password)
    removeSession(db.empty, sha256(cred.token))
    db.accounts.push(AccountEntry {
        uid,
        profile: Account {
            uxid,
            nickname: "",
            email: "",
            passwordSalt: salt,
            passwordHash: hash
        },
        sessions: [
            Session {
                tokenHash: sha256(cred.token),
                expiresAt: now() + SESSION_TTL
            }
        ]
    })
    save(db)
    return Ok

# login 的目标可以是 uid，也可以是非空 uxid；都从 cred.uid 取。
fn login(cred: Credential, password: str) -> Result<void>:
    require cred.uid != "", "permission denied"
    db = load()
    guest = findSession(db.empty, sha256(cred.token))
    require guest != none and not expired(guest), "permission denied"

    targetUid = resolveLogin(cred.uid)
    require targetUid != none, "permission denied"
    target = findAccount(db, targetUid)
    require target != none, "account not found"
    require verifyPassword(password, target.profile), "permission denied"

    removeSession(db.empty, sha256(cred.token))
    target.sessions.push(Session {
        tokenHash: sha256(cred.token),
        expiresAt: now() + SESSION_TTL
    })
    save(db)
    return Ok

# 游客没有 continue；continue 允许 uid=""，由 token 反查生成的 uid。
fn continue(cred: Credential) -> Result<{ uid: str, token: Token }>:
    db = load()
    tokenHash = sha256(cred.token)
    entry = findEntry(db, tokenHash)
    require entry != none and entry.uid != "", "permission denied"
    if cred.uid != "":
        require entry.uid == cred.uid, "permission denied"

    session = findSession(entry, tokenHash)
    require session != none, "permission denied"
    if expired(session):
        removeSession(entry, tokenHash)
        save(db)
        return Err("permission denied")

    session.expiresAt = now() + SESSION_TTL
    save(db)
    return Ok({ uid: entry.uid, token: cred.token })

# 游客也允许 logout；gateway 在游客断连时会自动调用它。
fn doLogout(cred: Credential) -> Result<void>:
    require cred.token != "", "permission denied"
    db = load()
    entry = findEntry(db, sha256(cred.token))
    require entry != none, "permission denied"
    removeSession(entry, sha256(cred.token))
    save(db)
    return Ok

# 改密码：只动 profile，不删 sessions。
fn setPassword(cred: Credential, plaintext: str) -> Result<void>:
    require cred.uid != "", "permission denied"
    db = load()
    entry = findAccount(db, cred.uid)
    require entry != none, "account not found"
    session = findSession(entry, sha256(cred.token))
    require session != none, "permission denied"
    require plaintext != "", "invalid argument"

    salt, hash = scrypt(plaintext)
    entry.profile.passwordSalt = salt
    entry.profile.passwordHash = hash
    save(db)
    return Ok

fn setUxid(cred: Credential, uid: str, uxid: str) -> Result<void>:
    require cred.uid == uid, "permission denied"
    require uxid == "" or validUxid(uxid), "invalid argument"
    db = load()
    entry = findAccount(db, uid)
    require entry != none, "not found"
    require uxid == "" or findAccount(db, uxid) == none, "already exists"
    row = DB.query("select uid from uxid_index where uxid = ?", uxid)
    require row == none or row.uid == uid, "already exists"

    entry.profile.uxid = uxid
    save(db)
    return Ok
```

## 7. 虚拟节点

store 动作统一写成 `fn <action> on <path>`。路径相对 `/account`；精确路径优先于 `<uid>` 模式。

可用的节点路径：

```text
/account
/account/token
/account/register
/account/login
/account/continue
/account/logout
/account/<uid>
/account/<uid>/nickname
/account/<uid>/email
/account/<uid>/password
```

### open

```text
fn open on /account/token (cred: Credential, options: Options) -> Result<Fd>:
    require options.read and not options.write, "permission denied"
    return Ok(Fd { path: ["token"], cred, options, pending: none })

fn open on /account/register (cred: Credential, options: Options) -> Result<Fd>:
    require options.write and not options.read, "permission denied"
    require cred.uid == "", "permission denied"
    require guestSession(cred) != none, "permission denied"
    return Ok(Fd { path: ["register"], cred, options, pending: none })

fn open on /account/login (cred: Credential, options: Options) -> Result<Fd>:
    require options.write and not options.read, "permission denied"
    require cred.uid != "", "permission denied"
    require guestSession(cred) != none, "permission denied"
    return Ok(Fd { path: ["login"], cred, options, pending: none })

fn open on /account/continue (cred: Credential, options: Options) -> Result<Fd>:
    require options.read and not options.write, "permission denied"
    entry = findEntry(load(), sha256(cred.token))
    require entry != none and entry.uid != "", "permission denied"
    if cred.uid != "":
        require entry.uid == cred.uid, "permission denied"
    return Ok(Fd { path: ["continue"], cred, options, pending: none })

fn open on /account/logout (cred: Credential, options: Options) -> Result<Fd>:
    require options.write and not options.read, "permission denied"
    require findEntry(load(), sha256(cred.token)) != none, "permission denied"
    return Ok(Fd { path: ["logout"], cred, options, pending: none })

fn open on /account (cred: Credential, options: Options) -> Result<Fd>:
    require identityOf(cred) != none, "permission denied"
    require not options.write, "is a directory"
    return Ok(Fd { path: [], cred, options, pending: none })

fn open on /account/<uid> (cred: Credential, options: Options) -> Result<Fd>:
    require identityOf(cred) != none, "permission denied"
    require findAccount(load(), uid) != none, "not found"
    require not options.write, "is a directory"
    return Ok(Fd { path: [uid], cred, options, pending: none })

fn open on /account/<uid>/uxid (cred: Credential, options: Options) -> Result<Fd>:
    require identityOf(cred) != none, "permission denied"
    require findAccount(load(), uid) != none, "not found"
    # 公开读，本人写
    require options.read or (options.write and cred.uid == uid), "permission denied"
    return Ok(Fd { path: [uid, "uxid"], cred, options, pending: none })

fn open on /account/<uid>/nickname (cred: Credential, options: Options) -> Result<Fd>:
    require identityOf(cred) != none, "permission denied"
    require findAccount(load(), uid) != none, "not found"
    # 公开读，本人写
    require options.read or (options.write and cred.uid == uid), "permission denied"
    return Ok(Fd { path: [uid, "nickname"], cred, options, pending: none })

fn open on /account/<uid>/email (cred: Credential, options: Options) -> Result<Fd>:
    require identityOf(cred) != none, "permission denied"
    require findAccount(load(), uid) != none, "not found"
    require cred.uid == uid, "permission denied"
    return Ok(Fd { path: [uid, "email"], cred, options, pending: none })

fn open on /account/<uid>/password (cred: Credential, options: Options) -> Result<Fd>:
    require identityOf(cred) != none, "permission denied"
    require findAccount(load(), uid) != none, "not found"
    require cred.uid == uid and options.write and not options.read, "permission denied"
    return Ok(Fd { path: [uid, "password"], cred, options, pending: none })
```

### read

```text
fn read on /account/token (fd: Fd, options: ReadOptions) -> Result<bytes>:
    return readToken(fd)

fn read on /account/continue (fd: Fd, options: ReadOptions) -> Result<bytes>:
    result = continue(fd.cred)
    require result.ok, "permission denied"
    return Ok(json(result.value))

fn read on /account/register (fd: Fd, options: ReadOptions) -> Result<bytes>:
    return Err("permission denied")

fn read on /account/login (fd: Fd, options: ReadOptions) -> Result<bytes>:
    return Err("permission denied")

fn read on /account/logout (fd: Fd, options: ReadOptions) -> Result<bytes>:
    return Err("permission denied")

fn read on /account (fd: Fd, options: ReadOptions) -> Result<bytes>:
    return Err("is a directory")

fn read on /account/<uid> (fd: Fd, options: ReadOptions) -> Result<bytes>:
    return Err("is a directory")

fn read on /account/<uid>/uxid (fd: Fd, options: ReadOptions) -> Result<bytes>:
    account = findAccount(load(), uid)
    require account != none, "not found"
    return Ok(bytes(account.profile.uxid))

fn read on /account/<uid>/nickname (fd: Fd, options: ReadOptions) -> Result<bytes>:
    account = findAccount(load(), uid)
    require account != none, "not found"
    return Ok(bytes(account.profile.nickname))

fn read on /account/<uid>/email (fd: Fd, options: ReadOptions) -> Result<bytes>:
    account = findAccount(load(), uid)
    require account != none, "not found"
    return Ok(bytes(account.profile.email))

fn read on /account/<uid>/password (fd: Fd, options: ReadOptions) -> Result<bytes>:
    return Err("permission denied")
```

### write

```text
fn write on /account/register (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    payload = json.parse(text(data))
    return register(fd.cred, payload.password)

fn write on /account/login (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    payload = json.parse(text(data))
    return login(fd.cred, payload.password)

fn write on /account/logout (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    return doLogout(fd.cred)

fn write on /account/token (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    return Err("permission denied")

fn write on /account/continue (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    return Err("permission denied")

fn write on /account (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    return Err("is a directory")

fn write on /account/<uid> (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    return Err("is a directory")

fn write on /account/<uid>/uxid (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    return setUxid(fd.cred, uid, text(data))

fn write on /account/<uid>/nickname (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    require fd.cred.uid == uid, "permission denied"
    db = load()
    account = findAccount(db, uid)
    require account != none, "not found"
    account.profile.nickname = text(data)
    save(db)
    return Ok

fn write on /account/<uid>/email (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    require fd.cred.uid == uid, "permission denied"
    db = load()
    account = findAccount(db, uid)
    require account != none, "not found"
    account.profile.email = text(data)
    save(db)
    return Ok

fn write on /account/<uid>/password (fd: Fd, data: bytes, options: WriteOptions) -> Result<void>:
    return setPassword(fd.cred, text(data))
```

### readdir

```text
fn readdir on /account (fd: Fd) -> Result<str[]>:
    db = load()
    return Ok([
        account.uid for account in db.accounts
        if account.uid not in RESERVED
    ])

fn readdir on /account/<uid> (fd: Fd) -> Result<str[]>:
    # password 是虚拟节点，不列出来
    return Ok([ "uxid", "nickname", "email" ])

fn readdir on /account/token (fd: Fd) -> Result<str[]>:
    return Err("not a directory")

fn readdir on /account/register (fd: Fd) -> Result<str[]>:
    return Err("not a directory")

fn readdir on /account/login (fd: Fd) -> Result<str[]>:
    return Err("not a directory")

fn readdir on /account/continue (fd: Fd) -> Result<str[]>:
    return Err("not a directory")

fn readdir on /account/logout (fd: Fd) -> Result<str[]>:
    return Err("not a directory")
```

### getattr

```text
fn getattr on /account (cred: Credential) -> Result<Stat>:
    require identityOf(cred) != none, "permission denied"
    return Ok(Stat { type: "d", size: 0 })

fn getattr on /account/token (cred: Credential) -> Result<Stat>:
    return Ok(Stat { type: "f", size: 0 })

fn getattr on /account/register (cred: Credential) -> Result<Stat>:
    return Ok(Stat { type: "f", size: 0 })

fn getattr on /account/login (cred: Credential) -> Result<Stat>:
    return Ok(Stat { type: "f", size: 0 })

fn getattr on /account/continue (cred: Credential) -> Result<Stat>:
    return Ok(Stat { type: "f", size: 0 })

fn getattr on /account/logout (cred: Credential) -> Result<Stat>:
    return Ok(Stat { type: "f", size: 0 })

fn getattr on /account/<uid> (cred: Credential) -> Result<Stat>:
    require identityOf(cred) != none, "permission denied"
    require findAccount(load(), uid) != none, "not found"
    return Ok(Stat { type: "d", size: 0 })

fn getattr on /account/<uid>/uxid (cred: Credential) -> Result<Stat>:
    require identityOf(cred) != none, "permission denied"
    account = findAccount(load(), uid)
    require account != none, "not found"
    return Ok(Stat { type: "f", size: length(bytes(account.profile.uxid)) })

fn getattr on /account/<uid>/nickname (cred: Credential) -> Result<Stat>:
    require identityOf(cred) != none, "permission denied"
    account = findAccount(load(), uid)
    require account != none, "not found"
    return Ok(Stat { type: "f", size: length(bytes(account.profile.nickname)) })

fn getattr on /account/<uid>/email (cred: Credential) -> Result<Stat>:
    require identityOf(cred) != none, "permission denied"
    account = findAccount(load(), uid)
    require account != none, "not found"
    return Ok(Stat { type: "f", size: length(bytes(account.profile.email)) })

fn getattr on /account/<uid>/password (cred: Credential) -> Result<Stat>:
    return Ok(Stat { type: "f", size: 0 })
```

### rename / rmdir / mkdir / unlink / close

```text
# uid 是系统生成的，不支持 rename。
fn rename on /account/<uid> (cred: Credential, to: str[]) -> Result<void>:
    return Err("permission denied")

# 只允许删自己。
fn rmdir on /account/<uid> (cred: Credential) -> Result<void>:
    require cred.uid == uid, "permission denied"
    require identityOf(cred) != none, "permission denied"
    db = load()
    db.accounts = [
        account for account in db.accounts
        if account.uid != uid
    ]
    save(db)
    return Ok

fn mkdir on /account/<uid> (cred: Credential) -> Result<void>:
    return Err("permission denied")

fn unlink on /account/<uid>/<field> (cred: Credential) -> Result<void>:
    return Err("permission denied")

fn close on <fd> (fd: Fd) -> Result<void>:
    fd.pending = none
    return Ok
```

## 8. Gateway

```text
Conn = {
    identity: Credential | none,
    guest: Credential | none,
    promoted: bool,
    tokenFds: Fd[],
    continueFds: Fd[]
}

on connect:
    conn = Conn {
        identity: none,
        guest: none,
        promoted: false,
        tokenFds: [],
        continueFds: []
    }

on call(frame):
    cred = frame.credential ?? conn.identity ?? { uid: "", token: "" }
    result = invoke(frame.request, cred)

    # 游客 token 的 read：记住游客身份，断连时自动 logout
    if frame.request is open(path = "/account/token") and result.ok:
        conn.tokenFds.push(result.fd)
    if frame.request is read(fd in conn.tokenFds) and result.ok:
        { token } = json(result.value)
        conn.guest = { uid: "", token }
        conn.identity = conn.guest

    # register/login 成功即已转正；即使还没 continue，断连也不要删 token
    if frame.request is write on "/account/register" or "/account/login" and result.ok:
        conn.promoted = true

    # 已登录的 continue：缓存 uid + token
    if frame.request is open(path = "/account/continue") and result.ok:
        conn.continueFds.push(result.fd)
    if frame.request is read(fd in conn.continueFds) and result.ok:
        { uid, token } = json(result.value)
        conn.identity = { uid, token }
        conn.guest = none

    # 手动 logout 后不要重复 logout
    if frame.request is write on "/account/logout" and result.ok:
        conn.identity = none
        conn.guest = none

on disconnect:
    # 只清理“从未转正”的游客 token；已登录 session 保留。
    if conn.guest != none and not conn.promoted:
        invoke("/account/logout", conn.guest)
```
