import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DatabaseSync } from '@kernel/sqlite';
import { ulid } from 'ulid';
import { removeAccountFromGroups } from './group';
import { accountDbPath } from './paths';
import {
  Bytes,
  Bytes2JSON,
  Credential,
  JSON2Bytes,
  Kernel,
  Path,
  ReadDirOptions,
  ReadOptions,
  readdirPage,
  Registry,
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
 * 账户 store：`/account`。
 *
 * - 整份 Database（empty + accounts）作为 JSON 存在 SQLite 的 state 表；
 * - 每个 AccountEntry 自己带 sessions；Session 里存 tokenHash + expiresAt；
 * - 不构造 Auth，身份就是 `{ uid, token }`，uid/token 从 Credential 取；
 * - 游客 token 在 empty.sessions；游客不能 continue；
 * - uid 由 register 生成，不支持 rename。
 *
 * 旧库直接删掉重建：这里会 drop 旧的 accounts / sessions / guest_tokens。
 */

type Account = {
  uxid: string;
  nickname: string;
  email: string;
  passwordSalt: string;
  passwordHash: string;
};

type Session = {
  tokenHash: string;
  expiresAt: number;
};

type AccountEntry = {
  uid: string;
  profile: Account;
  sessions: Session[];
};

type Database = {
  empty: AccountEntry;
  accounts: AccountEntry[];
};

type PendingToken = {
  token: string;
  expiresAt: number;
};

const GUEST_TTL = 10 * 60 * 1000;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS: ScryptOptions = { N: 16384, r: 8, p: 1 };
const RESERVED = new Set([
  'token',
  'register',
  'login',
  'continue',
  'logout',
  'verify',
  'uidof',
]);
/** 账号字段名也不能当 uxid，避免和虚拟节点混淆。 */
const ACCOUNT_FIELDS = new Set(['uxid', 'nickname', 'email', 'password']);
const UXID_MIN = 11; // 必须大于 10 个字符

const derive = promisify(scrypt) as (
  password: string,
  salt: Uint8Array,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS state (
  uid TEXT PRIMARY KEY,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS uxid_index (
  uxid TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE
);
`;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function emptyProfile(): Account {
  return {
    uxid: '',
    nickname: '',
    email: '',
    passwordSalt: '',
    passwordHash: '',
  };
}

function emptyEntry(): AccountEntry {
  return { uid: '', profile: emptyProfile(), sessions: [] };
}

/** uxid 的形状：> 10 字符、单个合法路径段、不和虚拟节点/字段名冲突。 */
function validUxid(uxid: string): boolean {
  if (uxid.length < UXID_MIN) return false;
  const path = Path.of(uxid);
  if (path === undefined || path.length !== 1) return false;
  return !RESERVED.has(uxid) && !ACCOUNT_FIELDS.has(uxid);
}

function findSession(
  entry: AccountEntry,
  tokenHash: string,
): Session | undefined {
  return entry.sessions.find((session) => session.tokenHash === tokenHash);
}

function findEntry(db: Database, tokenHash: string): AccountEntry | undefined {
  if (findSession(db.empty, tokenHash) !== undefined) return db.empty;
  return db.accounts.find(
    (account) => findSession(account, tokenHash) !== undefined,
  );
}

function findAccount(db: Database, uid: string): AccountEntry | undefined {
  return db.accounts.find((account) => account.uid === uid);
}

function expired(session: Session): boolean {
  return session.expiresAt <= Date.now();
}

function removeSession(entry: AccountEntry, tokenHash: string): void {
  entry.sessions = entry.sessions.filter(
    (session) => session.tokenHash !== tokenHash,
  );
}

export class AccountStore implements Store {
  readonly registry: Registry;
  readonly kernel: Kernel;

  private readonly db: DatabaseSync;
  /** 内存里的整份数据；构造时读一次，之后读操作不再碰 DB。 */
  private data: Database;
  /** token 节点 fd → 已经发出去的游客 token；原文不落库，只能放内存。 */
  private readonly pendingTokens = new Map<StoreFd, PendingToken>();

  constructor(registry: Registry, kernel: Kernel, dbPath?: string) {
    this.registry = registry;
    this.kernel = kernel;

    const location = dbPath ?? accountDbPath();
    if (location !== ':memory:')
      mkdirSync(path.dirname(location), { recursive: true });
    this.db = new DatabaseSync(location);
    this.db.exec('PRAGMA journal_mode = WAL');

    // 旧库直接丢弃，不做迁移。
    // 上一版 state 是 (id, data)；现在按 uid 一行，旧表直接丢掉。
    const columns = this.db
      .prepare("PRAGMA table_info('state')")
      .all() as Record<string, unknown>[];
    const hasUid = columns.some((column) => String(column['name']) === 'uid');
    if (columns.length > 0 && !hasUid) this.db.exec('DROP TABLE state');
    this.db.exec(SCHEMA);

    // empty 也占一行；uid 同时是主键和 data 里的字段。
    this.db
      .prepare('INSERT OR IGNORE INTO state (uid, data) VALUES (?, ?)')
      .run('', JSON.stringify(emptyEntry()));

    this.data = this.readDatabase();
    this.syncUxidIndex(this.data);
  }

  dispose(): void {
    try {
      this.db.close();
    } catch {
      /* 已经关掉就算了 */
    }
  }

  // ----- 存储

  private readDatabase(): Database {
    const rows = this.db.prepare('SELECT uid, data FROM state').all() as Record<
      string,
      unknown
    >[];

    let empty = emptyEntry();
    const accounts: AccountEntry[] = [];

    for (const row of rows) {
      try {
        const entry = JSON.parse(String(row['data'] ?? '')) as
          AccountEntry | undefined;
        if (
          entry === undefined ||
          typeof entry !== 'object' ||
          typeof entry.uid !== 'string'
        )
          continue;

        // 主键和 data 里的 uid 必须一致。
        if (entry.uid !== String(row['uid'])) continue;
        if (entry.profile === undefined || typeof entry.profile !== 'object')
          continue;
        if (typeof entry.profile.uxid !== 'string') entry.profile.uxid = '';
        if (entry.uid === '') empty = entry;
        else accounts.push(entry);
      } catch {
        continue;
      }
    }

    return { empty, accounts };
  }

  private load(): Database {
    return this.data;
  }

  private save(db: Database): void {
    this.db.exec('DELETE FROM state');

    const insert = this.db.prepare(
      'INSERT INTO state (uid, data) VALUES (?, ?)',
    );
    insert.run(db.empty.uid, JSON.stringify(db.empty));
    for (const account of db.accounts)
      insert.run(account.uid, JSON.stringify(account));

    this.syncUxidIndex(db);
  }

  /** uxid → uid 的索引，和 state 在同一个事务里重建。 */
  private syncUxidIndex(db: Database): void {
    this.db.exec('DELETE FROM uxid_index');
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO uxid_index (uxid, uid) VALUES (?, ?)',
    );
    for (const account of db.accounts) {
      if (account.profile.uxid !== '')
        insert.run(account.profile.uxid, account.uid);
    }
  }

  /** 登录标识只接受 uid；uxid → uid 由客户端的 uidof 查询完成。 */
  private resolveLogin(identifier: string): string | undefined {
    if (identifier === '') return undefined;
    return findAccount(this.load(), identifier)?.uid;
  }

  /** uxid → uid；空 uxid 不参与查找。 */
  private uidOf(uxid: string): string | undefined {
    if (uxid === '') return undefined;
    const row = this.db
      .prepare('SELECT uid FROM uxid_index WHERE uxid = ?')
      .get(uxid) as Record<string, unknown> | undefined;
    return row === undefined ? undefined : String(row['uid']);
  }

  private validateUxid(
    db: Database,
    uid: string,
    uxid: string,
  ): StoreResult<void> | undefined {
    if (uxid === '') return undefined;
    if (!validUxid(uxid)) return StoreResult.error('invalid argument');
    if (findAccount(db, uxid) !== undefined)
      return StoreResult.error('already exists');

    const row = this.db
      .prepare('SELECT uid FROM uxid_index WHERE uxid = ?')
      .get(uxid) as Record<string, unknown> | undefined;
    if (row !== undefined && String(row['uid']) !== uid)
      return StoreResult.error('already exists');

    return undefined;
  }

  private setUxid(
    cred: Credential,
    uid: string,
    uxid: string,
  ): StoreResult<void> {
    if (cred.uid !== uid) return StoreResult.error('permission denied');

    return this.mutate((db) => {
      const account = findAccount(db, uid);
      if (account === undefined) return StoreResult.error('not found');

      const failure = this.validateUxid(db, uid, uxid);
      if (failure !== undefined) return failure;

      account.profile.uxid = uxid;
      return StoreResult.ok();
    });
  }

  private mutate<T>(fn: (db: Database) => StoreResult<T>): StoreResult<T> {
    let result: StoreResult<T>;
    try {
      result = fn(this.data);
    } catch {
      this.data = this.readDatabase();
      return StoreResult.error('invalid argument');
    }

    if (!result.ok) return result;

    try {
      this.db.exec('BEGIN IMMEDIATE');
      this.save(this.data);
      this.db.exec('COMMIT');
      return result;
    } catch {
      this.rollback();
      this.data = this.readDatabase();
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

  // ----- 身份

  /** Credential.uid 必须和 token 指向的 entry 一致；游客就是 uid === ''。 */
  private identityOf(cred: Credential): AccountEntry | undefined {
    const db = this.load();
    const tokenHash = hashToken(cred.token);
    const entry = findEntry(db, tokenHash);
    if (entry === undefined || entry.uid !== cred.uid) return undefined;

    const session = findSession(entry, tokenHash);
    if (session === undefined) return undefined;
    if (!expired(session)) return entry;

    this.mutate((current) => {
      const found = findEntry(current, tokenHash);
      if (found !== undefined) removeSession(found, tokenHash);
      return StoreResult.ok();
    });
    return undefined;
  }

  /** register/login 用：cred.uid 不参与查找，token 必须是 empty 里的游客 session。 */
  private guestSession(cred: Credential): Session | undefined {
    return findSession(this.load().empty, hashToken(cred.token));
  }

  /** register 后的第一次 continue 允许 uid=''，由 token 反查生成的 uid。 */
  private entryOfToken(cred: Credential): AccountEntry | undefined {
    return findEntry(this.load(), hashToken(cred.token));
  }

  /**
   * /account/verify 的 payload：`{ uid, token }`。
   * 只验证身份是否存在且未过期；身份无效统一返回 invalid argument。
   */
  private verifyPayload(data: Bytes): StoreResult<void> {
    const payload = Bytes2JSON<Record<string, unknown>>(data);
    if (payload === undefined) return StoreResult.error('invalid argument');

    const uid = payload['uid'];
    const token = payload['token'];
    if (typeof uid !== 'string' || typeof token !== 'string')
      return StoreResult.error('invalid argument');
    if (uid === '0') return StoreResult.error('invalid argument');

    const entry = this.identityOf(Credential.create(uid, token));
    return entry === undefined
      ? StoreResult.error('invalid argument')
      : StoreResult.ok();
  }

  // ----- 密码

  private async derivePassword(
    password: string,
  ): Promise<{ salt: string; hash: string }> {
    const salt = randomBytes(16);
    const hash = await derive(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
    return {
      salt: salt.toString('base64'),
      hash: hash.toString('base64'),
    };
  }

  private async verifyPassword(
    profile: Account,
    password: string,
  ): Promise<boolean> {
    if (
      password === '' ||
      profile.passwordSalt === '' ||
      profile.passwordHash === ''
    )
      return false;

    const salt = Buffer.from(profile.passwordSalt, 'base64');
    const expected = Buffer.from(profile.passwordHash, 'base64');
    const derived = await derive(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
    return (
      derived.length === expected.length && timingSafeEqual(derived, expected)
    );
  }

  // ----- 认证操作

  private issueGuestToken(): StoreResult<PendingToken> {
    return this.mutate((db) => {
      const token = ulid();
      const expiresAt = Date.now() + GUEST_TTL;
      db.empty.sessions.push({ tokenHash: hashToken(token), expiresAt });
      return StoreResult.ok({ token, expiresAt });
    });
  }

  private async registerWith(
    cred: Credential,
    password: string,
    uxid = '',
  ): Promise<StoreResult<void>> {
    if (cred.uid !== '') return StoreResult.error('permission denied');
    if (password === '') return StoreResult.error('invalid argument');
    if (uxid !== '' && !validUxid(uxid))
      return StoreResult.error('invalid argument');

    const guest = this.guestSession(cred);
    if (guest === undefined || expired(guest))
      return StoreResult.error('permission denied');

    const profile = await this.derivePassword(password);
    const tokenHash = hashToken(cred.token);

    return this.mutate((db) => {
      const current = findSession(db.empty, tokenHash);
      if (current === undefined || expired(current))
        return StoreResult.error('permission denied');

      const uid = ulid();
      if (findAccount(db, uid) !== undefined)
        return StoreResult.error('already exists');

      const uxidFailure = this.validateUxid(db, uid, uxid);
      if (uxidFailure !== undefined) return uxidFailure;

      removeSession(db.empty, tokenHash);
      db.accounts.push({
        uid,
        profile: {
          uxid,
          nickname: '',
          email: '',
          passwordSalt: profile.salt,
          passwordHash: profile.hash,
        },
        sessions: [{ tokenHash, expiresAt: Date.now() + SESSION_TTL }],
      });
      return StoreResult.ok();
    });
  }

  private async loginWith(
    cred: Credential,
    password: string,
  ): Promise<StoreResult<void>> {
    if (cred.uid === '' || password === '')
      return StoreResult.error('permission denied');

    const targetUid = this.resolveLogin(cred.uid);
    if (targetUid === undefined) return StoreResult.error('permission denied');

    const target = findAccount(this.load(), targetUid);
    if (target === undefined) return StoreResult.error('permission denied');
    if (!(await this.verifyPassword(target.profile, password)))
      return StoreResult.error('permission denied');

    const tokenHash = hashToken(cred.token);
    return this.mutate((db) => {
      const guest = findSession(db.empty, tokenHash);
      if (guest === undefined || expired(guest))
        return StoreResult.error('permission denied');

      const account = findAccount(db, targetUid);
      if (account === undefined) return StoreResult.error('not found');

      removeSession(db.empty, tokenHash);
      account.sessions.push({
        tokenHash,
        expiresAt: Date.now() + SESSION_TTL,
      });
      return StoreResult.ok();
    });
  }

  private continueRead(cred: Credential): StoreResult<Bytes> {
    const tokenHash = hashToken(cred.token);

    return this.mutate((db) => {
      const entry = findEntry(db, tokenHash);
      if (entry === undefined || entry.uid === '')
        return StoreResult.error('permission denied');
      if (cred.uid !== '' && entry.uid !== cred.uid)
        return StoreResult.error('permission denied');

      const session = findSession(entry, tokenHash);
      if (session === undefined) return StoreResult.error('permission denied');
      if (expired(session)) return StoreResult.error('permission denied');

      session.expiresAt = Date.now() + SESSION_TTL;
      return StoreResult.ok(JSON2Bytes({ uid: entry.uid, token: cred.token }));
    });
  }

  private doLogout(cred: Credential): StoreResult<void> {
    const tokenHash = hashToken(cred.token);

    return this.mutate((db) => {
      const entry = findEntry(db, tokenHash);
      if (entry === undefined) return StoreResult.error('permission denied');
      removeSession(entry, tokenHash);
      return StoreResult.ok();
    });
  }

  private async setPassword(
    cred: Credential,
    plaintext: string,
  ): Promise<StoreResult<void>> {
    if (cred.uid === '') return StoreResult.error('permission denied');
    if (plaintext === '') return StoreResult.error('invalid argument');

    const profile = await this.derivePassword(plaintext);
    const tokenHash = hashToken(cred.token);

    return this.mutate((db) => {
      const account = findAccount(db, cred.uid);
      if (account === undefined) return StoreResult.error('not found');

      const session = findSession(account, tokenHash);
      if (session === undefined || expired(session))
        return StoreResult.error('permission denied');

      account.profile.passwordSalt = profile.salt;
      account.profile.passwordHash = profile.hash;
      return StoreResult.ok();
    });
  }

  // ----- 文件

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

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const relative = path.relative;
    const key = relative.key();

    if (key === 'token') {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (key.startsWith('uidof/')) {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      if (relative.length !== 2) return StoreResult.error('not found');
      const uxid = relative.rest(1).key();
      if (this.uidOf(uxid) === undefined) return StoreResult.error('not found');
      return this.newHandle('f', path, options, cred);
    }

    if (key === 'verify') {
      // 只给 gateway 内部使用；gateway 会禁止客户端拿 uid=0 连接。
      if (cred.uid !== '0' || options.read || !options.write)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (key === 'register') {
      if (options.read || !options.write || cred.uid !== '')
        return StoreResult.error('permission denied');
      const guest = this.guestSession(cred);
      if (guest === undefined || expired(guest))
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (key === 'login') {
      if (options.read || !options.write || cred.uid === '')
        return StoreResult.error('permission denied');
      const guest = this.guestSession(cred);
      if (guest === undefined || expired(guest))
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (key === 'continue') {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      const entry = this.entryOfToken(cred);
      if (entry === undefined || entry.uid === '')
        return StoreResult.error('permission denied');
      if (cred.uid !== '' && entry.uid !== cred.uid)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (key === 'logout') {
      if (options.read || !options.write)
        return StoreResult.error('permission denied');
      if (this.entryOfToken(cred) === undefined)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (key === '') {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', path, options, cred);
    }

    const uid = relative.at(0);
    if (uid === undefined) return StoreResult.error('not found');
    const account = findAccount(this.load(), uid);
    if (account === undefined) return StoreResult.error('not found');

    const field = relative.rest(1).key();
    if (field === '') {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', path, options, cred);
    }

    if (field === 'uxid') {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      if (options.write && cred.uid !== uid)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'nickname') {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      if (options.write && cred.uid !== uid)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'email') {
      if (this.identityOf(cred) === undefined || cred.uid !== uid)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'password') {
      if (this.identityOf(cred) === undefined || cred.uid !== uid)
        return StoreResult.error('permission denied');
      if (options.read || !options.write)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    return StoreResult.error('not found');
  }

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');

    const relative = handle.path.relative;
    const key = relative.key();

    if (key.startsWith('uidof/')) {
      if (relative.length !== 2) return StoreResult.error('not found');
      const uxid = relative.rest(1).key();
      const uid = this.uidOf(uxid);
      if (uid === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(uid), options));
    }

    if (key === 'token') {
      let pending = this.pendingTokens.get(fd);
      if (pending === undefined) {
        const issued = this.issueGuestToken();
        if (!issued.ok) return issued;
        pending = issued.value;
        this.pendingTokens.set(fd, pending);
      }
      return StoreResult.ok(Bytes.slice(JSON2Bytes(pending), options));
    }

    if (key === 'continue') {
      const session = this.continueRead(handle.credential);
      if (!session.ok) return session;
      return StoreResult.ok(Bytes.slice(session.value, options));
    }

    if (
      key === 'token' ||
      key === 'register' ||
      key === 'login' ||
      key === 'logout' ||
      key === 'verify'
    )
      return StoreResult.error('permission denied');

    if (key === '') return StoreResult.error('is a directory');

    const uid = relative.at(0);
    if (uid === undefined) return StoreResult.error('not found');
    const account = findAccount(this.load(), uid);
    if (account === undefined) return StoreResult.error('not found');

    const field = relative.rest(1).key();
    if (field === '') return StoreResult.error('is a directory');
    if (field === 'uxid')
      return StoreResult.ok(
        Bytes.slice(Bytes.from(account.profile.uxid), options),
      );
    if (field === 'nickname')
      return StoreResult.ok(
        Bytes.slice(Bytes.from(account.profile.nickname), options),
      );
    if (field === 'email')
      return StoreResult.ok(
        Bytes.slice(Bytes.from(account.profile.email), options),
      );
    if (field === 'password') return StoreResult.error('permission denied');
    return StoreResult.error('not found');
  }

  async write(
    fd: StoreFd,
    data: Bytes,
    options: WriteOptions,
  ): Promise<StoreResult<void>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.write) return StoreResult.error('permission denied');

    const relative = handle.path.relative;
    const key = relative.key();

    if (key === 'register' || key === 'login') {
      const payload = Bytes2JSON<Record<string, unknown>>(data);
      if (payload === undefined || typeof payload !== 'object')
        return StoreResult.error('invalid argument');
      const password = payload['password'];
      const uxid = payload['uxid'];
      if (typeof password !== 'string')
        return StoreResult.error('invalid argument');
      if (uxid !== undefined && typeof uxid !== 'string')
        return StoreResult.error('invalid argument');

      return key === 'register'
        ? this.registerWith(handle.credential, password, uxid ?? '')
        : this.loginWith(handle.credential, password);
    }

    if (key === 'verify') return this.verifyPayload(data);

    if (key === 'logout') return this.doLogout(handle.credential);

    if (key === 'token' || key === 'continue')
      return StoreResult.error('permission denied');

    if (key === '') return StoreResult.error('is a directory');

    const uid = relative.at(0);
    if (uid === undefined) return StoreResult.error('not found');
    const field = relative.rest(1).key();
    if (field === '') return StoreResult.error('is a directory');

    if (field === 'uxid') {
      if (handle.credential.uid !== uid)
        return StoreResult.error('permission denied');
      return this.setUxid(handle.credential, uid, Bytes.to(data));
    }

    if (field === 'nickname' || field === 'email') {
      if (handle.credential.uid !== uid)
        return StoreResult.error('permission denied');

      const text = Bytes.to(data);
      return this.mutate((db) => {
        const account = findAccount(db, uid);
        if (account === undefined) return StoreResult.error('not found');
        account.profile[field] = options.append
          ? account.profile[field] + text
          : text;
        return StoreResult.ok();
      });
    }

    if (field === 'password')
      return this.setPassword(handle.credential, Bytes.to(data));

    return StoreResult.error('not found');
  }

  async readdir(
    fd: StoreFd,
    options: ReadDirOptions,
  ): Promise<StoreResult<string[]>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');

    const relative = handle.path.relative;
    const key = relative.key();

    if (key === '')
      return StoreResult.ok(
        readdirPage(
          this.load()
            .accounts.map((account) => account.uid)
            .filter((uid) => !RESERVED.has(uid)),
          options,
        ),
      );

    const uid = relative.at(0);
    if (uid === undefined) return StoreResult.error('not found');
    const account = findAccount(this.load(), uid);
    if (account === undefined) return StoreResult.error('not found');

    if (relative.rest(1).key() !== '')
      return StoreResult.error('not a directory');
    return StoreResult.ok(readdirPage(['uxid', 'nickname', 'email'], options));
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    this.pendingTokens.delete(fd);
    return this.registry.unregisterHandle(fd);
  }

  // ----- 目录

  async mkdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  async rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    if (cred.uid === '') return StoreResult.error('permission denied');
    if (this.identityOf(cred) === undefined)
      return StoreResult.error('permission denied');

    const relative = path.relative;
    if (relative.length !== 1 || relative.at(0) !== cred.uid)
      return StoreResult.error('permission denied');

    const result = this.mutate((db) => {
      const account = findAccount(db, cred.uid);
      if (account === undefined) return StoreResult.error('not found');
      db.accounts = db.accounts.filter((item) => item.uid !== cred.uid);
      return StoreResult.ok();
    });

    if (result.ok) removeAccountFromGroups(cred.uid);
    return result;
  }

  /** uid 是系统生成的，不支持 rename。 */
  async rename(
    _cred: Credential,
    _from: StorePath,
    _to: StorePath,
  ): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  async unlink(
    _cred: Credential,
    _path: StorePath,
  ): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  async getattr(
    cred: Credential,
    path: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    const relative = path.relative;
    const key = relative.key();

    if (key.startsWith('uidof/')) {
      if (relative.length !== 2) return StoreResult.error('not found');
      const uid = this.uidOf(relative.rest(1).key());
      if (uid === undefined) return StoreResult.error('not found');
      return StoreResult.ok({ type: 'f', size: Bytes.from(uid).length });
    }

    if (RESERVED.has(key)) return StoreResult.ok({ type: 'f', size: 0 });

    if (key === '') {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }

    const uid = relative.at(0);
    if (uid === undefined) return StoreResult.error('not found');
    const account = findAccount(this.load(), uid);
    if (account === undefined) return StoreResult.error('not found');

    const field = relative.rest(1).key();
    if (field === '') {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }
    if (field === 'password') return StoreResult.ok({ type: 'f', size: 0 });
    if (field === 'nickname' || field === 'email' || field === 'uxid') {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      return StoreResult.ok({
        type: 'f',
        size: Bytes.from(account.profile[field]).length,
      });
    }
    return StoreResult.error('not found');
  }
}
