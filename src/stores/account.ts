import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DatabaseSync } from '@kernel/sqlite';
import { ulid } from 'ulid';
import { accountDbPath } from './paths';
import {
  Bytes,
  Credential,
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
  StoreRouter,
  StoreStat,
  StoreType,
  WatchOptions,
  WriteOptions,
} from '@kernel';

/**
 * 账户 store。
 *
 * uxid 是账号的登录别名，存放在 uxid_index；它不是 profile 字段，
 * 因此 readdir /account/<uid> 不返回 uxid，profile JSON 里也不存 uxid。
 */
type Account = {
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
const ACCOUNT_FIELDS = new Set(['nickname', 'email', 'password']);
const UXID_MIN = 11;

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
  uid TEXT PRIMARY KEY,
  uxid TEXT NOT NULL UNIQUE
);
`;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function emptyProfile(): Account {
  return {
    nickname: '',
    email: '',
    passwordSalt: '',
    passwordHash: '',
  };
}

function emptyEntry(): AccountEntry {
  return { uid: '', profile: emptyProfile(), sessions: [] };
}

function validUxid(uxid: string): boolean {
  if (uxid.length < UXID_MIN) return false;
  const parsed = Path.of(uxid);
  if (parsed === undefined || parsed.length !== 1) return false;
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
  private data: Database;
  private readonly pendingTokens = new Map<StoreFd, string>();
  private readonly router = new StoreRouter();

  constructor(registry: Registry, kernel: Kernel, dbPath?: string) {
    this.registry = registry;
    this.kernel = kernel;

    const location = dbPath ?? accountDbPath();
    if (location !== ':memory:')
      mkdirSync(path.dirname(location), { recursive: true });
    this.db = new DatabaseSync(location);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec(SCHEMA);
    this.db
      .prepare('INSERT OR IGNORE INTO state (uid, data) VALUES (?, ?)')
      .run('', JSON.stringify(emptyEntry()));

    this.data = this.readDatabase();
    this.registerRoutes();
  }

  dispose(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }

  // ----- storage

  private readDatabase(): Database {
    const rows = this.db.prepare('SELECT uid, data FROM state').all() as Record<
      string,
      unknown
    >[];
    let empty = emptyEntry();
    const accounts: AccountEntry[] = [];

    for (const row of rows)
      try {
        const entry = JSON.parse(String(row['data'] ?? '')) as
          AccountEntry | undefined;
        if (
          entry === undefined ||
          typeof entry !== 'object' ||
          typeof entry.uid !== 'string' ||
          entry.uid !== String(row['uid']) ||
          entry.profile === undefined ||
          typeof entry.profile !== 'object'
        )
          continue;
        if (entry.uid === '') empty = entry;
        else accounts.push(entry);
      } catch {
        continue;
      }

    return { empty, accounts };
  }

  private save(db: Database): void {
    this.db.exec('DELETE FROM state');
    const insert = this.db.prepare(
      'INSERT INTO state (uid, data) VALUES (?, ?)',
    );
    insert.run(db.empty.uid, JSON.stringify(db.empty));
    for (const account of db.accounts)
      insert.run(account.uid, JSON.stringify(account));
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
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      this.data = this.readDatabase();
      return StoreResult.error('invalid argument');
    }
  }

  private load(): Database {
    return this.data;
  }

  private updateAccount(
    uid: string,
    change: (account: AccountEntry) => StoreResult<void>,
  ): StoreResult<void> {
    return this.mutate((db) => {
      const account = findAccount(db, uid);
      if (account === undefined) return StoreResult.error('not found');
      return change(account);
    });
  }

  private uidOf(uxid: string): string | undefined {
    if (uxid === '') return undefined;
    const row = this.db
      .prepare('SELECT uid FROM uxid_index WHERE uxid = ?')
      .get(uxid) as Record<string, unknown> | undefined;
    return row === undefined ? undefined : String(row['uid']);
  }

  private uxidOf(uid: string): string {
    const row = this.db
      .prepare('SELECT uxid FROM uxid_index WHERE uid = ?')
      .get(uid) as Record<string, unknown> | undefined;
    return row === undefined ? '' : String(row['uxid']);
  }

  private setUxid(uid: string, uxid: string): StoreResult<void> {
    const account = findAccount(this.load(), uid);
    if (account === undefined) return StoreResult.error('not found');
    if (uxid !== '' && !validUxid(uxid))
      return StoreResult.error('invalid argument');
    if (uxid !== '') {
      const owner = this.uidOf(uxid);
      if (owner !== undefined && owner !== uid)
        return StoreResult.error('already exists');
    }

    try {
      this.db.exec('BEGIN IMMEDIATE');
      this.db.prepare('DELETE FROM uxid_index WHERE uid = ?').run(uid);
      if (uxid !== '')
        this.db
          .prepare('INSERT INTO uxid_index (uid, uxid) VALUES (?, ?)')
          .run(uid, uxid);
      this.db.exec('COMMIT');
      return StoreResult.ok();
    } catch {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      return StoreResult.error('already exists');
    }
  }

  private identityOf(cred: Credential): AccountEntry | undefined {
    const tokenHash = hashToken(cred.token);
    const entry = findEntry(this.load(), tokenHash);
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

  private guestSession(cred: Credential): Session | undefined {
    return findSession(this.load().empty, hashToken(cred.token));
  }

  private entryOfToken(cred: Credential): AccountEntry | undefined {
    return findEntry(this.load(), hashToken(cred.token));
  }

  private continueEntry(cred: Credential): AccountEntry | undefined {
    const entry = this.entryOfToken(cred);
    if (entry === undefined || entry.uid === '') return undefined;
    if (cred.uid !== '' && entry.uid !== cred.uid) return undefined;
    const session = findSession(entry, hashToken(cred.token));
    if (session === undefined || expired(session)) return undefined;
    return entry;
  }

  private continueRefresh(cred: Credential): StoreResult<void> {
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
      return StoreResult.ok();
    });
  }

  private verifyPayload(data: Bytes): StoreResult<void> {
    const parts = Bytes.to(data).split('\0');
    if (parts.length !== 2) return StoreResult.error('invalid argument');
    const [uid, token] = parts;
    if (uid === undefined || token === undefined || token === '' || uid === '0')
      return StoreResult.error('invalid argument');
    return this.identityOf(Credential.create(uid, token)) === undefined
      ? StoreResult.error('invalid argument')
      : StoreResult.ok();
  }

  private async derivePassword(
    password: string,
  ): Promise<{ salt: string; hash: string }> {
    const salt = randomBytes(16);
    const hash = await derive(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
    return { salt: salt.toString('base64'), hash: hash.toString('base64') };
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

  private issueGuestToken(): StoreResult<string> {
    return this.mutate((db) => {
      const token = ulid();
      db.empty.sessions.push({
        tokenHash: hashToken(token),
        expiresAt: Date.now() + GUEST_TTL,
      });
      return StoreResult.ok(token);
    });
  }

  private async registerWith(
    cred: Credential,
    password: string,
  ): Promise<StoreResult<void>> {
    if (cred.uid !== '') return StoreResult.error('permission denied');
    if (password === '') return StoreResult.error('invalid argument');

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

      removeSession(db.empty, tokenHash);
      db.accounts.push({
        uid,
        profile: {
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
    const targetUid = findAccount(this.load(), cred.uid)?.uid;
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

  private doLogout(cred: Credential): StoreResult<void> {
    const tokenHash = hashToken(cred.token);
    return this.mutate((db) => {
      const entry = findEntry(db, tokenHash);
      if (entry === undefined) return StoreResult.error('permission denied');
      removeSession(entry, tokenHash);
      return StoreResult.ok();
    });
  }

  private writeProfileField(
    uid: string,
    field: 'nickname' | 'email',
    text: string,
    append: boolean,
  ): StoreResult<void> {
    return this.updateAccount(uid, (account) => {
      account.profile[field] = append ? account.profile[field] + text : text;
      return StoreResult.ok();
    });
  }

  private async setPassword(
    uid: string,
    plaintext: string,
  ): Promise<StoreResult<void>> {
    if (plaintext === '') return StoreResult.error('invalid argument');
    const profile = await this.derivePassword(plaintext);
    return this.updateAccount(uid, (account) => {
      account.profile.passwordSalt = profile.salt;
      account.profile.passwordHash = profile.hash;
      return StoreResult.ok();
    });
  }

  private async cleanupGroups(uid: string): Promise<void> {
    const prefix = Path.from('/group');
    if (prefix === undefined) return;
    const store = this.registry.get(prefix);
    if (store === undefined) return;

    const credential = Credential.create(uid);
    const root = StorePath.of(prefix, Path.root);
    const listed = await this.readdirAt(store, credential, root);
    if (listed === undefined) return;

    for (const gid of listed) {
      const owner = await this.readGroupText(
        store,
        credential,
        `/group/${gid}/owner`,
      );
      if (owner !== uid) continue;

      const admins = await this.groupAdmins(store, credential, gid);
      if (admins.length === 0) {
        await store.rmdir(
          credential,
          this.groupPath(`/group/${gid}`, gid),
        );
        continue;
      }

      const admin = admins[Math.floor(Math.random() * admins.length)];
      if (admin === undefined) continue;
      const transferred = await this.writeGroupText(
        store,
        credential,
        `/group/${gid}/owner`,
        admin,
      );
      if (!transferred) continue;

      await store.unlink(
        Credential.create(admin),
        this.groupPath(`/group/${gid}/members/${uid}`, `${gid}/members/${uid}`),
      );
    }
  }

  private groupPath(absolute: string, relative: string): StorePath {
    const abs = Path.from(absolute);
    const rel = Path.from(relative);
    if (abs === undefined || rel === undefined) return StorePath.of(Path.root);
    return StorePath.of(abs, rel);
  }

  private async readGroupText(
    store: Store,
    credential: Credential,
    absolute: string,
  ): Promise<string | undefined> {
    const path = this.groupPath(absolute, absolute.replace(/^\/group\/?/, ''));
    const opened = await store.open(credential, path, StoreOptions.read);
    if (!opened.ok) return undefined;
    const read = await store.read(opened.value, ReadOptions.all);
    await store.close(opened.value);
    return read.ok ? Bytes.to(read.value) : undefined;
  }

  private async readdirAt(
    store: Store,
    credential: Credential,
    path: StorePath,
  ): Promise<string[] | undefined> {
    const opened = await store.open(credential, path, StoreOptions.read);
    if (!opened.ok) return undefined;
    const listed = await store.readdir(opened.value, {
      offset: 0,
      limit: Number.MAX_SAFE_INTEGER,
    });
    await store.close(opened.value);
    return listed.ok ? listed.value : undefined;
  }

  private async groupAdmins(
    store: Store,
    credential: Credential,
    gid: string,
  ): Promise<string[]> {
    const members = await this.readdirAt(
      store,
      credential,
      this.groupPath(`/group/${gid}/members`, `${gid}/members`),
    );
    if (members === undefined) return [];
    const admins: string[] = [];
    for (const member of members) {
      if (member === credential.uid) continue;
      const role = await this.readGroupText(
        store,
        credential,
        `/group/${gid}/members/${member}`,
      );
      if (role === 'admin') admins.push(member);
    }
    return admins;
  }

  private async writeGroupText(
    store: Store,
    credential: Credential,
    absolute: string,
    text: string,
  ): Promise<boolean> {
    const path = this.groupPath(absolute, absolute.replace(/^\/group\/?/, ''));
    const opened = await store.open(credential, path, StoreOptions.write);
    if (!opened.ok) return false;
    const written = await store.write(
      opened.value,
      Bytes.from(text),
      WriteOptions.overwrite,
    );
    await store.close(opened.value);
    return written.ok;
  }

  private deleteAccount(uid: string): StoreResult<void> {
    try {
      this.db.exec('BEGIN IMMEDIATE');
      this.db.prepare('DELETE FROM uxid_index WHERE uid = ?').run(uid);
      this.db.prepare('DELETE FROM state WHERE uid = ?').run(uid);
      this.db.exec('COMMIT');
      this.data = this.readDatabase();
      return StoreResult.ok();
    } catch {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      return StoreResult.error('invalid argument');
    }
  }

  private stat(type: StoreType, size = 0): StoreResult<StoreStat> {
    return StoreResult.ok({ type, size });
  }

  private async newHandle(
    type: StoreType,
    storePath: StorePath,
    options: StoreOptions,
    credential: Credential,
  ): Promise<StoreResult<StoreFd>> {
    const handle = await StoreHandle.create(
      this.registry,
      type,
      storePath,
      options,
      credential,
    );
    return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
  }

  private async withHandle<T>(
    fd: StoreFd,
    fn: (handle: StoreHandle) => StoreResult<T> | Promise<StoreResult<T>>,
  ): Promise<StoreResult<T>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    return fn(handle);
  }

  private registerRoutes(): void {
    const r = this.router;

    r.addRoute('open', 'token', async (cred, storePath, options) => {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    });
    r.addRoute(
      'open',
      'uidof/<uxid>',
      async (cred, storePath, options, uxid) => {
        if (options.write || !options.read)
          return StoreResult.error('permission denied');
        if (this.uidOf(uxid) === undefined)
          return StoreResult.error('not found');
        return this.newHandle('f', storePath, options, cred);
      },
    );
    r.addRoute('open', 'verify', async (cred, storePath, options) => {
      if (cred.uid !== '0' || options.read || !options.write)
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    });
    r.addRoute('open', 'register', async (cred, storePath, options) => {
      if (options.read || !options.write || cred.uid !== '')
        return StoreResult.error('permission denied');
      const guest = this.guestSession(cred);
      if (guest === undefined || expired(guest))
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    });
    r.addRoute('open', 'login', async (cred, storePath, options) => {
      if (options.read || !options.write || cred.uid === '')
        return StoreResult.error('permission denied');
      const guest = this.guestSession(cred);
      if (guest === undefined || expired(guest))
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    });
    r.addRoute('open', 'continue', async (cred, storePath, options) => {
      if (this.continueEntry(cred) === undefined)
        return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    });
    for (const field of ['uid', 'token'] as const)
      r.addRoute(
        'open',
        `continue/${field}`,
        async (cred, storePath, options) => {
          if (options.write || !options.read)
            return StoreResult.error('permission denied');
          if (this.continueEntry(cred) === undefined)
            return StoreResult.error('permission denied');
          return this.newHandle('f', storePath, options, cred);
        },
      );

    r.addRoute('open', 'logout', async (cred, storePath, options) => {
      if (options.read || !options.write)
        return StoreResult.error('permission denied');
      if (this.entryOfToken(cred) === undefined)
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    });
    r.addRoute('open', '', async (cred, storePath, options) => {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', storePath, options, cred);
    });
    r.addRoute('open', '<uid>', async (cred, storePath, options, uid) => {
      if (findAccount(this.load(), uid) === undefined)
        return StoreResult.error('not found');
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', storePath, options, cred);
    });
    for (const field of ['nickname'] as const)
      r.addRoute(
        'open',
        `<uid>/${field}`,
        async (cred, storePath, options, uid) => {
          if (this.identityOf(cred) === undefined)
            return StoreResult.error('permission denied');
          if (options.write && cred.uid !== uid)
            return StoreResult.error('permission denied');
          return this.newHandle('f', storePath, options, cred);
        },
      );

    r.addRoute('open', '<uid>/email', async (cred, storePath, options, uid) => {
      if (this.identityOf(cred) === undefined || cred.uid !== uid)
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    });
    r.addRoute('open', '<uid>/uxid', async (cred, storePath, options, uid) => {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      if (options.write && cred.uid !== uid)
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    });
    r.addRoute(
      'open',
      '<uid>/password',
      async (cred, storePath, options, uid) => {
        if (this.identityOf(cred) === undefined || cred.uid !== uid)
          return StoreResult.error('permission denied');
        if (options.read || !options.write)
          return StoreResult.error('permission denied');
        return this.newHandle('f', storePath, options, cred);
      },
    );

    r.addRoute('read', 'token', async (fd, options) => {
      let token = this.pendingTokens.get(fd);
      if (token === undefined) {
        const issued = this.issueGuestToken();
        if (!issued.ok) return issued;
        token = issued.value;
        this.pendingTokens.set(fd, token);
      }
      return StoreResult.ok(Bytes.slice(Bytes.from(token), options));
    });
    r.addRoute('read', 'uidof/<uxid>', async (_fd, options, uxid) => {
      const uid = this.uidOf(uxid);
      if (uid === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(uid), options));
    });
    for (const field of ['uid', 'token'] as const)
      r.addRoute('read', `continue/${field}`, async (fd, options) =>
        this.withHandle(fd, (handle) => {
          const entry = this.continueEntry(handle.credential);
          if (entry === undefined)
            return StoreResult.error('permission denied');
          const value = field === 'uid' ? entry.uid : handle.credential.token;
          return StoreResult.ok(Bytes.slice(Bytes.from(value), options));
        }),
      );

    for (const field of ['nickname', 'email'] as const)
      r.addRoute('read', `<uid>/${field}`, async (_fd, options, uid) => {
        const account = findAccount(this.load(), uid);
        if (account === undefined) return StoreResult.error('not found');
        return StoreResult.ok(
          Bytes.slice(Bytes.from(account.profile[field]), options),
        );
      });

    r.addRoute('read', '<uid>/uxid', async (_fd, options, uid) => {
      if (findAccount(this.load(), uid) === undefined)
        return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(this.uxidOf(uid)), options));
    });
    for (const on of ['', 'continue', '<uid>'] as const)
      r.addRoute('read', on, async () => StoreResult.error('is a directory'));

    r.addRoute('read', '<uid>/password', async () =>
      StoreResult.error('permission denied'),
    );

    r.addRoute('write', 'register', async (fd, data) =>
      this.withHandle(fd, (handle) =>
        this.registerWith(handle.credential, Bytes.to(data)),
      ),
    );
    r.addRoute('write', 'login', async (fd, data) =>
      this.withHandle(fd, (handle) =>
        this.loginWith(handle.credential, Bytes.to(data)),
      ),
    );
    r.addRoute('write', 'verify', async (_fd, data) =>
      this.verifyPayload(data),
    );
    r.addRoute('write', 'logout', async (fd) =>
      this.withHandle(fd, (handle) => this.doLogout(handle.credential)),
    );
    r.addRoute('write', 'continue', async (fd) =>
      this.withHandle(fd, (handle) => this.continueRefresh(handle.credential)),
    );
    for (const field of ['nickname', 'email'] as const)
      r.addRoute('write', `<uid>/${field}`, async (fd, data, options, uid) =>
        this.withHandle(fd, (handle) => {
          if (handle.credential.uid !== uid)
            return StoreResult.error('permission denied');
          return this.writeProfileField(
            uid,
            field,
            Bytes.to(data),
            options.append,
          );
        }),
      );

    r.addRoute('write', '<uid>/uxid', async (fd, data, _options, uid) =>
      this.withHandle(fd, (handle) => {
        if (handle.credential.uid !== uid)
          return StoreResult.error('permission denied');
        return this.setUxid(uid, Bytes.to(data));
      }),
    );
    r.addRoute('write', '<uid>/password', async (fd, data, _options, uid) =>
      this.withHandle(fd, (handle) => {
        if (handle.credential.uid !== uid)
          return StoreResult.error('permission denied');
        return this.setPassword(uid, Bytes.to(data));
      }),
    );

    r.addRoute('readdir', '', async (_fd, options) =>
      StoreResult.ok(
        readdirPage(
          this.load()
            .accounts.map((account) => account.uid)
            .filter((uid) => !RESERVED.has(uid)),
          options,
        ),
      ),
    );
    r.addRoute('readdir', 'continue', async () =>
      StoreResult.ok(['uid', 'token']),
    );
    r.addRoute('readdir', '<uid>', async (_fd, options, uid) => {
      if (findAccount(this.load(), uid) === undefined)
        return StoreResult.error('not found');
      return StoreResult.ok(readdirPage(['nickname', 'email'], options));
    });

    r.addRoute('rmdir', '<uid>', async (cred, _path, uid) => {
      if (cred.uid === '' || cred.uid !== uid)
        return StoreResult.error('permission denied');
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      await this.cleanupGroups(uid);
      return this.deleteAccount(uid);
    });

    r.addRoute('getattr', 'token', async () => this.stat('f'));
    r.addRoute('getattr', 'uidof/<uxid>', async (_cred, _path, uxid) => {
      const uid = this.uidOf(uxid);
      if (uid === undefined) return StoreResult.error('not found');
      return this.stat('f', Bytes.from(uid).length);
    });
    r.addRoute('getattr', 'continue', async () => this.stat('d'));
    for (const field of ['uid', 'token', 'password'] as const)
      r.addRoute('getattr', `continue/${field}`, async () => this.stat('f'));

    for (const on of ['register', 'login', 'logout', 'verify'] as const)
      r.addRoute('getattr', on, async () => this.stat('f'));

    r.addRoute('getattr', '', async (cred) => {
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      return this.stat('d');
    });
    r.addRoute('getattr', '<uid>', async (cred, _path, uid) => {
      if (findAccount(this.load(), uid) === undefined)
        return StoreResult.error('not found');
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      return this.stat('d');
    });
    for (const field of ['nickname', 'email'] as const)
      r.addRoute('getattr', `<uid>/${field}`, async (cred, _path, uid) => {
        const account = findAccount(this.load(), uid);
        if (account === undefined) return StoreResult.error('not found');
        if (this.identityOf(cred) === undefined)
          return StoreResult.error('permission denied');
        return this.stat('f', Bytes.from(account.profile[field]).length);
      });

    r.addRoute('getattr', '<uid>/uxid', async (cred, _path, uid) => {
      if (findAccount(this.load(), uid) === undefined)
        return StoreResult.error('not found');
      if (this.identityOf(cred) === undefined)
        return StoreResult.error('permission denied');
      return this.stat('f', Bytes.from(this.uxidOf(uid)).length);
    });
  }

  // ----- Store interface

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    return this.router.invoke('open', path.relative, [
      cred,
      path,
      options,
    ]) as Promise<StoreResult<StoreFd>>;
  }

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');
    return this.router.invoke('read', handle.path.relative, [
      fd,
      options,
    ]) as Promise<StoreResult<Bytes>>;
  }

  async write(
    fd: StoreFd,
    data: Bytes,
    options: WriteOptions,
  ): Promise<StoreResult<void>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.write) return StoreResult.error('permission denied');
    return this.router.invoke('write', handle.path.relative, [
      fd,
      data,
      options,
    ]) as Promise<StoreResult<void>>;
  }

  async readdir(
    fd: StoreFd,
    options: ReadDirOptions,
  ): Promise<StoreResult<string[]>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');
    return this.router.invoke('readdir', handle.path.relative, [
      fd,
      options,
    ]) as Promise<StoreResult<string[]>>;
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    this.pendingTokens.delete(fd);
    return this.registry.unregisterHandle(fd);
  }

  async watch(
    _cred: Credential,
    _path: StorePath,
    _options: WatchOptions,
  ): Promise<StoreResult<StoreFd>> {
    return StoreResult.error('invalid argument');
  }

  async mkdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  async rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    return this.router.invoke('rmdir', path.relative, [cred, path]) as Promise<
      StoreResult<void>
    >;
  }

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
    return this.router.invoke('getattr', path.relative, [
      cred,
      path,
    ]) as Promise<StoreResult<StoreStat>>;
  }
}
