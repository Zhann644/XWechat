import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';
import { env } from 'node:process';
import { promisify } from 'node:util';
import { DatabaseSync } from '@kernel/sqlite';
import { ulid } from 'ulid';
import {
  Bytes,
  Bytes2JSON,
  Credential,
  JSON2Bytes,
  Kernel,
  Path,
  ReadOptions,
  Registry,
  Segment,
  Store,
  StoreFd,
  StoreHandle,
  StoreOptions,
  StorePath,
  StoreResult,
  StoreStat,
  StoreType,
  WriteOptions,
} from '@kernel';

/**
 * 账户 store：`/account/<uid>/...`，账号、密码、token 全在这里。
 *
 * 游客身份：
 * - `read /account/token` 发一个 ULID 临时 token，记录在 account 0 的
 *   guest_tokens 表里；
 * - 游客 token 只能看公开字段（board / nickname、账号目录），私有字段拒绝；
 * - `write /account/register` `{uid,password}`：建号并把临时 token 转正；
 * - `write /account/login` `{uid,password}`：校验后把临时 token 转正；
 * - `read /account/continue`：用 Credential 里的 token 查当前会话（游客或已登录）。
 *
 * token 的"当前身份"由 token 本身决定，Credential.uid 只作参考；这样客户端
 * 无法靠填 uid 冒充别人。普通文件路径仍然按 token 解析出来的 uid 判权限。
 */

type Account = {
  readonly board: string;
  readonly nickname: string;
  readonly email: string;
  readonly passwordHash: Uint8Array;
  readonly passwordSalt: Uint8Array;
};

type Field = 'board' | 'nickname' | 'email';

type Inner = Field | 'dir' | 'password' | 'logout';

type AuthName = 'token' | 'register' | 'login' | 'continue';

type Node =
  | { readonly kind: 'root' }
  | { readonly kind: 'auth'; readonly name: AuthName }
  | {
      readonly kind: 'account';
      readonly uid: Segment;
      readonly account: Account;
      readonly inner: Path;
    };

/** token 节点 read 的响应缓存；register/login/continue 都是直接操作。 */
type AuthState = {
  response?: Bytes;
};

type Auth = {
  readonly uid: string;
  readonly token: string;
  readonly guest: boolean;
  readonly expiresAt: number;
};

const ACCOUNT_NAMES: Segment[] = ['board', 'nickname', 'selfspace'];
const SELFSPACE_NAMES: Segment[] = ['email'];

/** 保留 uid / 根节点名。 */
const RESERVED = new Set([
  '0',
  'token',
  'register',
  'login',
  'continue',
  'logout',
]);

const GUEST_TTL = 10 * 60 * 1000;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS: ScryptOptions = { N: 16384, r: 8, p: 1 };
const EMPTY = new Uint8Array(0);

const derive = promisify(scrypt) as (
  password: string,
  salt: Uint8Array,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  uid TEXT PRIMARY KEY,
  board TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  password_hash BLOB NOT NULL DEFAULT x'',
  password_salt BLOB NOT NULL DEFAULT x'',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_uid ON sessions (uid);
CREATE TABLE IF NOT EXISTS guest_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
`;

function innerAt(inner: Path): Inner | undefined {
  if (inner.isRoot) return 'dir';
  switch (inner.key()) {
    case 'board':
      return 'board';
    case 'nickname':
      return 'nickname';
    case 'selfspace':
      return 'dir';
    case 'selfspace/email':
      return 'email';
    case 'password':
      return 'password';
    case 'logout':
      return 'logout';
  }
  return undefined;
}

function canRead(uid: string, owner: Segment, field: Field): boolean {
  return field !== 'email' || uid === owner;
}

function canWrite(uid: string, owner: Segment, field: Field): boolean {
  return field === 'board' || uid === owner;
}

function canEnter(uid: string, owner: Segment, inner: Path): boolean {
  return inner.isRoot || uid === owner;
}

function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function asBytes(value: unknown): Uint8Array {
  return value instanceof Uint8Array ? value : EMPTY;
}

export class AccountStore implements Store {
  readonly registry: Registry;
  readonly kernel: Kernel;

  private readonly db: DatabaseSync;
  /** token 节点 fd → read 时生成的临时 token。 */
  private readonly authStates = new Map<StoreFd, AuthState>();

  constructor(registry: Registry, kernel: Kernel, dbPath?: string) {
    this.registry = registry;
    this.kernel = kernel;

    const location = dbPath ?? env['XWECHAT_DB'] ?? 'xwechat.db';
    this.db = new DatabaseSync(location);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec(SCHEMA);

    // account 0 是游客 token 的登记处，不能登录/改名/删除。
    this.db
      .prepare('INSERT OR IGNORE INTO accounts (uid, created_at) VALUES (?, ?)')
      .run('0', Date.now());

    const now = Date.now();
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    this.db.prepare('DELETE FROM guest_tokens WHERE expires_at <= ?').run(now);
  }

  dispose(): void {
    try {
      this.db.close();
    } catch {
      /* 已经关掉就算了 */
    }
  }

  // ----- 路径

  private accountOf(uid: string): Account | undefined {
    const row = this.db
      .prepare(
        'SELECT board, nickname, email, password_hash, password_salt FROM accounts WHERE uid = ?',
      )
      .get(uid) as Record<string, unknown> | undefined;
    if (row === undefined) return undefined;
    return {
      board: String(row['board'] ?? ''),
      nickname: String(row['nickname'] ?? ''),
      email: String(row['email'] ?? ''),
      passwordHash: asBytes(row['password_hash']),
      passwordSalt: asBytes(row['password_salt']),
    };
  }

  private resolve(path: StorePath): StoreResult<Node> {
    const relative = path.relative;
    if (relative.isRoot) return StoreResult.ok({ kind: 'root' });

    const first = relative.at(0) as Segment;

    if (relative.length === 1) {
      if (
        first === 'token' ||
        first === 'register' ||
        first === 'login' ||
        first === 'continue'
      ) {
        return StoreResult.ok({ kind: 'auth', name: first });
      }
    }

    const account = this.accountOf(first);
    if (account === undefined) return StoreResult.error('not found');

    const inner = relative.rest(1);
    if (innerAt(inner) === undefined) return StoreResult.error('not found');
    return StoreResult.ok({ kind: 'account', uid: first, account, inner });
  }

  private target(fd: StoreFd): StoreHandle | undefined {
    return this.registry.getHandle(fd);
  }

  private async newHandle(
    type: StoreType,
    path: StorePath,
    options: StoreOptions,
    credential: Credential,
  ): Promise<StoreResult<StoreFd>> {
    const handle = await StoreHandle.create(
      this.registry,
      type,
      path,
      options,
      credential,
    );
    return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
  }

  // ----- token / 身份

  private authOf(credential: Credential): Auth | undefined {
    const token = credential.token;
    if (token === '') return undefined;

    const tokenHash = digest(token);
    const now = Date.now();

    const session = this.db
      .prepare('SELECT uid, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as Record<string, unknown> | undefined;
    if (session !== undefined) {
      const expiresAt = Number(session['expires_at']);
      if (!Number.isFinite(expiresAt) || expiresAt <= now) {
        this.db
          .prepare('DELETE FROM sessions WHERE token_hash = ?')
          .run(tokenHash);
        return undefined;
      }
      return {
        uid: String(session['uid']),
        token,
        guest: false,
        expiresAt,
      };
    }

    const guest = this.db
      .prepare('SELECT expires_at FROM guest_tokens WHERE token_hash = ?')
      .get(tokenHash) as Record<string, unknown> | undefined;
    if (guest !== undefined) {
      const expiresAt = Number(guest['expires_at']);
      if (!Number.isFinite(expiresAt) || expiresAt <= now) {
        this.db
          .prepare('DELETE FROM guest_tokens WHERE token_hash = ?')
          .run(tokenHash);
        return undefined;
      }
      return { uid: '', token, guest: true, expiresAt };
    }

    return undefined;
  }

  private refresh(auth: Auth): number {
    const now = Date.now();
    if (auth.guest) {
      const next = now + GUEST_TTL;
      this.db
        .prepare('UPDATE guest_tokens SET expires_at = ? WHERE token_hash = ?')
        .run(next, digest(auth.token));
      return next;
    }
    const next = now + SESSION_TTL;
    this.db
      .prepare(
        'UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?',
      )
      .run(now, next, digest(auth.token));
    return next;
  }

  /** read /account/token：发一个 ULID 临时 token，登记在 account 0 下。 */
  private createGuestToken(): StoreResult<Bytes> {
    const token = ulid();
    const expiresAt = Date.now() + GUEST_TTL;
    try {
      this.db
        .prepare(
          'INSERT INTO guest_tokens (token_hash, expires_at, created_at) VALUES (?, ?, ?)',
        )
        .run(digest(token), expiresAt, Date.now());
      return StoreResult.ok(JSON2Bytes({ token, expiresAt }));
    } catch {
      return StoreResult.error('already exists');
    }
  }

  private async verifyPassword(
    uid: string,
    password: string,
  ): Promise<StoreResult<void>> {
    if (password === '') return StoreResult.error('permission denied');

    const account = this.accountOf(uid);
    if (account === undefined || account.passwordHash.length === 0)
      return StoreResult.error('permission denied');

    const derived = await derive(
      password,
      account.passwordSalt,
      KEY_LENGTH,
      SCRYPT_OPTIONS,
    );
    if (
      derived.length !== account.passwordHash.length ||
      !timingSafeEqual(derived, account.passwordHash)
    )
      return StoreResult.error('permission denied');

    return StoreResult.ok();
  }

  /** register write：建号 + 把临时 token 转正。 */
  private async registerWith(
    token: string,
    uid: string,
    password: string,
  ): Promise<StoreResult<void>> {
    if (uid === '' || password === '' || RESERVED.has(uid))
      return StoreResult.error('permission denied');

    const parsed = Path.of(uid);
    if (parsed === undefined || parsed.length !== 1)
      return StoreResult.error('invalid argument');

    const salt = randomBytes(16);
    const hash = await derive(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
    const tokenHash = digest(token);
    const now = Date.now();

    return this.runTransaction(() => {
      const inserted = this.db
        .prepare(
          "INSERT OR IGNORE INTO accounts (uid, board, nickname, email, password_hash, password_salt, created_at) VALUES (?, '', '', '', ?, ?, ?)",
        )
        .run(uid, hash, salt, now);
      if (Number(inserted.changes) === 0)
        return StoreResult.error('already exists');

      this.db
        .prepare('DELETE FROM guest_tokens WHERE token_hash = ?')
        .run(tokenHash);
      this.db
        .prepare(
          'INSERT INTO sessions (token_hash, uid, expires_at, last_seen) VALUES (?, ?, ?, ?)',
        )
        .run(tokenHash, uid, now + SESSION_TTL, now);
      return StoreResult.ok();
    });
  }

  /** login write：校验密码 + 把临时 token 转正。 */
  private async loginWith(
    token: string,
    uid: string,
    password: string,
  ): Promise<StoreResult<void>> {
    const verified = await this.verifyPassword(uid, password);
    if (!verified.ok) return verified;

    const tokenHash = digest(token);
    const now = Date.now();
    return this.runTransaction(() => {
      this.db
        .prepare('DELETE FROM guest_tokens WHERE token_hash = ?')
        .run(tokenHash);
      this.db
        .prepare(
          'INSERT INTO sessions (token_hash, uid, expires_at, last_seen) VALUES (?, ?, ?, ?)',
        )
        .run(tokenHash, uid, now + SESSION_TTL, now);
      return StoreResult.ok();
    });
  }

  /** continue read：把 token 当前身份（游客/已登录）回显出来。 */
  private continueRead(credential: Credential): StoreResult<Bytes> {
    const auth = this.authOf(credential);
    if (auth === undefined) return StoreResult.error('permission denied');
    const expiresAt = this.refresh(auth);
    return StoreResult.ok(
      JSON2Bytes({
        uid: auth.uid,
        token: auth.token,
        guest: auth.guest,
        expiresAt,
      }),
    );
  }

  // ----- 文件

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    const auth = this.authOf(cred);

    if (node.kind === 'auth') {
      if (node.name === 'token') {
        // 任何人都能领临时 token，不需要现有身份。
        if (options.write) return StoreResult.error('permission denied');
        if (!options.read) return StoreResult.error('permission denied');
      } else if (node.name === 'register' || node.name === 'login') {
        if (auth === undefined || !auth.guest)
          return StoreResult.error('permission denied');
        if (options.read) return StoreResult.error('permission denied');
        if (!options.write) return StoreResult.error('permission denied');
      } else {
        if (auth === undefined) return StoreResult.error('permission denied');
        if (options.write) return StoreResult.error('permission denied');
        if (!options.read) return StoreResult.error('permission denied');
      }

      const handle = await this.newHandle('f', path, options, cred);
      if (handle.ok && node.name === 'token')
        this.authStates.set(handle.value, {});
      return handle;
    }

    if (auth === undefined) return StoreResult.error('permission denied');

    if (node.kind === 'root') {
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', path, options, cred);
    }

    const at = innerAt(node.inner);
    if (at === 'dir') {
      if (options.write) return StoreResult.error('is a directory');
      if (options.read && !canEnter(auth.uid, node.uid, node.inner))
        return StoreResult.error('permission denied');
      return this.newHandle('d', path, options, cred);
    }

    if (at === 'password' || at === 'logout') {
      if (auth.guest || auth.uid !== node.uid)
        return StoreResult.error('permission denied');
      if (!options.write) return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (at === undefined) return StoreResult.error('not found');
    if (options.read && !canRead(auth.uid, node.uid, at))
      return StoreResult.error('permission denied');
    if (options.write && !canWrite(auth.uid, node.uid, at))
      return StoreResult.error('permission denied');
    return this.newHandle('f', path, options, cred);
  }

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = this.target(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');

    const authState = this.authStates.get(fd);
    if (authState !== undefined) {
      if (authState.response === undefined) {
        const created = this.createGuestToken();
        if (!created.ok) return created;
        authState.response = created.value;
      }
      return StoreResult.ok(Bytes.slice(authState.response, options));
    }

    const resolved = this.resolve(handle.path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;

    if (node.kind === 'auth') {
      if (node.name !== 'continue')
        return StoreResult.error('permission denied');
      const session = this.continueRead(handle.credential);
      if (!session.ok) return session;
      return StoreResult.ok(Bytes.slice(session.value, options));
    }

    if (node.kind !== 'account') return StoreResult.error('is a directory');
    const at = innerAt(node.inner);
    if (at === 'dir') return StoreResult.error('is a directory');
    if (at === 'password' || at === 'logout')
      return StoreResult.error('permission denied');
    if (at === undefined) return StoreResult.error('not found');
    return StoreResult.ok(Bytes.slice(Bytes.from(node.account[at]), options));
  }

  async write(
    fd: StoreFd,
    data: Bytes,
    options: WriteOptions,
  ): Promise<StoreResult<void>> {
    const handle = this.target(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.write) return StoreResult.error('permission denied');

    if (this.authStates.has(fd)) return StoreResult.error('permission denied');

    const resolved = this.resolve(handle.path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;

    if (node.kind === 'auth') {
      if (node.name !== 'register' && node.name !== 'login')
        return StoreResult.error('permission denied');

      const auth = this.authOf(handle.credential);
      if (auth === undefined || !auth.guest)
        return StoreResult.error('permission denied');

      const payload = Bytes2JSON<Record<string, unknown>>(data);
      if (payload === undefined || typeof payload !== 'object')
        return StoreResult.error('invalid argument');
      const record = payload as Record<string, unknown>;
      const uid = record['uid'];
      const password = record['password'];
      if (typeof uid !== 'string' || typeof password !== 'string')
        return StoreResult.error('invalid argument');

      return node.name === 'register'
        ? this.registerWith(auth.token, uid, password)
        : this.loginWith(auth.token, uid, password);
    }

    if (node.kind !== 'account') return StoreResult.error('is a directory');
    const at = innerAt(node.inner);
    if (at === 'dir') return StoreResult.error('is a directory');

    if (at === 'password') {
      const auth = this.authOf(handle.credential);
      if (auth === undefined || auth.guest || auth.uid !== node.uid)
        return StoreResult.error('permission denied');

      const password = Bytes.to(data);
      if (password === '') return StoreResult.error('invalid argument');
      const salt = randomBytes(16);
      const hash = await derive(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
      try {
        this.db
          .prepare(
            'UPDATE accounts SET password_hash = ?, password_salt = ? WHERE uid = ?',
          )
          .run(hash, salt, node.uid);
        // 改密码不吊销已有 token。
        return StoreResult.ok();
      } catch {
        return StoreResult.error('invalid argument');
      }
    }

    if (at === 'logout') {
      const auth = this.authOf(handle.credential);
      if (auth === undefined || auth.guest || auth.uid !== node.uid)
        return StoreResult.error('permission denied');
      return this.runTransaction(() => {
        this.db
          .prepare('DELETE FROM sessions WHERE token_hash = ? AND uid = ?')
          .run(digest(auth.token), node.uid);
        return StoreResult.ok();
      });
    }

    if (at === undefined) return StoreResult.error('not found');
    const text = Bytes.to(data);
    const next = options.append ? node.account[at] + text : text;
    try {
      this.db
        .prepare(`UPDATE accounts SET ${at} = ? WHERE uid = ?`)
        .run(next, node.uid);
      return StoreResult.ok();
    } catch {
      return StoreResult.error('invalid argument');
    }
  }

  async readdir(fd: StoreFd): Promise<StoreResult<Segment[]>> {
    const handle = this.target(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');

    const resolved = this.resolve(handle.path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;

    if (node.kind === 'root') {
      const rows = this.db
        .prepare("SELECT uid FROM accounts WHERE uid <> '0' ORDER BY uid")
        .all() as Record<string, unknown>[];
      const uids = rows
        .map((row) => String(row['uid']))
        .filter((uid) => !RESERVED.has(uid));
      return StoreResult.ok(uids);
    }

    if (node.kind !== 'account') return StoreResult.error('not a directory');
    const at = innerAt(node.inner);
    if (at !== 'dir') return StoreResult.error('not a directory');
    return StoreResult.ok([
      ...(node.inner.isRoot ? ACCOUNT_NAMES : SELFSPACE_NAMES),
    ]);
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    this.authStates.delete(fd);
    return this.registry.unregisterHandle(fd);
  }

  // ----- 目录

  /** 账号只能由 register 创建；mkdir 没有意义了。 */
  async mkdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  /** 只有已登录的本人能注销自己的账号；account 0 不能删。 */
  async rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const mine = this.own(cred, path);
    if (!mine.ok) return mine;

    return this.runTransaction(() => {
      this.db.prepare('DELETE FROM sessions WHERE uid = ?').run(mine.value.uid);
      this.db.prepare('DELETE FROM accounts WHERE uid = ?').run(mine.value.uid);
      return StoreResult.ok();
    });
  }

  /** 只有已登录的本人能改 uid；改 uid 会删掉该账号全部 session。 */
  async rename(
    cred: Credential,
    from: StorePath,
    to: StorePath,
  ): Promise<StoreResult<void>> {
    const mine = this.own(cred, from);
    if (!mine.ok) return mine;

    const relative = to.relative;
    if (relative.length !== 1) return StoreResult.error('invalid argument');
    const uid = relative.at(0) as Segment;
    if (uid === mine.value.uid) return StoreResult.error('invalid argument');
    if (RESERVED.has(uid)) return StoreResult.error('permission denied');
    if (this.accountOf(uid) !== undefined)
      return StoreResult.error('already exists');

    return this.runTransaction(() => {
      this.db
        .prepare(
          'INSERT INTO accounts (uid, board, nickname, email, password_hash, password_salt, created_at) SELECT ?, board, nickname, email, password_hash, password_salt, created_at FROM accounts WHERE uid = ?',
        )
        .run(uid, mine.value.uid);
      this.db.prepare('DELETE FROM accounts WHERE uid = ?').run(mine.value.uid);
      this.db.prepare('DELETE FROM sessions WHERE uid = ?').run(mine.value.uid);
      return StoreResult.ok();
    });
  }

  /** 字段一律不能删。 */
  async unlink(_cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    if (node.kind === 'account') {
      const at = innerAt(node.inner);
      if (at === 'dir') return StoreResult.error('is a directory');
      return StoreResult.error('permission denied');
    }
    return StoreResult.error('permission denied');
  }

  /** stat 要求有身份；游客能 stat 公开字段，私有字段只给 size。 */
  async getattr(
    cred: Credential,
    path: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    const auth = this.authOf(cred);

    if (node.kind === 'root') {
      if (auth === undefined) return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }
    if (node.kind === 'auth') {
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    if (auth === undefined) return StoreResult.error('permission denied');

    const at = innerAt(node.inner);
    if (at === 'dir') return StoreResult.ok({ type: 'd', size: 0 });
    if (at === 'password' || at === 'logout')
      return StoreResult.ok({ type: 'f', size: 0 });
    if (at === undefined) return StoreResult.error('not found');
    return StoreResult.ok({
      type: 'f',
      size: Bytes.from(node.account[at]).length,
    });
  }

  private own(
    cred: Credential,
    path: StorePath,
  ): StoreResult<{ uid: Segment; account: Account }> {
    const auth = this.authOf(cred);
    if (auth === undefined || auth.guest)
      return StoreResult.error('permission denied');

    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    if (node.kind !== 'account' || !node.inner.isRoot || node.uid !== auth.uid)
      return StoreResult.error('permission denied');
    if (node.uid === '0') return StoreResult.error('permission denied');
    return StoreResult.ok({ uid: node.uid, account: node.account });
  }

  private runTransaction<T>(fn: () => StoreResult<T>): StoreResult<T> {
    try {
      this.db.exec('BEGIN');
      const result = fn();
      this.db.exec(result.ok ? 'COMMIT' : 'ROLLBACK');
      return result;
    } catch {
      this.rollback();
      return StoreResult.error('invalid argument');
    }
  }

  private rollback(): void {
    try {
      this.db.exec('ROLLBACK');
    } catch {
      /* 事务已经不在就算了 */
    }
  }
}
