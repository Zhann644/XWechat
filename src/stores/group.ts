import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from '@kernel/sqlite';
import { monotonicFactory } from 'ulid';
import { groupsDir } from './paths';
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
 * 群 store：`/group`。
 *
 * - `index.db` 管 groups / members / settings / invites / applications / gid_index；
 * - 每个群一个消息库 `groups/<hash2>/<gid>.db`，第一次发消息才创建；
 * - `/group/create` 是“读创建”：服务端生成 gid，单事务写 index，返回 gid；
 * - gid 是唯一标识符，gxid 是辨识标识符；所有路径只用 gid。
 */

type Role = 'owner' | 'admin' | 'member';
type Visibility = 'private' | 'meta' | 'public';

type JoinSettings = {
  ownerAdd: boolean;
  invite: boolean;
  publicJoin: boolean;
  apply: boolean;
};

type GroupSettings = {
  join: JoinSettings;
};

type GroupRow = {
  gid: string;
  path: string;
  name: string;
  owner: string;
  visibility: Visibility;
  gxid: string;
};

type SettingsView = GroupSettings & {
  visibility: Visibility;
};

const nextId = monotonicFactory();
const GXID_MIN = 11;
const GROUP_FIELDS = new Set([
  'create',
  'discover',
  'gidof',
  'name',
  'gxid',
  'owner',
  'settings',
  'members',
  'messages',
  'invites',
  'applications',
  'apply',
  'join',
  'leave',
]);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS groups (
  gid TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  owner TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private',
  gxid TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS gid_index (
  gxid TEXT PRIMARY KEY,
  gid TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS members (
  gid TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (gid, uid)
);
CREATE INDEX IF NOT EXISTS members_uid ON members (uid);
CREATE TABLE IF NOT EXISTS settings (
  gid TEXT PRIMARY KEY,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
  gid TEXT NOT NULL,
  code TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS applications (
  gid TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY (gid, uid)
);
`;

const MESSAGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
  mid TEXT PRIMARY KEY,
  sender TEXT NOT NULL,
  body TEXT NOT NULL
);
`;

function defaultJoin(): JoinSettings {
  return {
    ownerAdd: true,
    invite: false,
    publicJoin: false,
    apply: false,
  };
}

function isVisibility(value: unknown): value is Visibility {
  return value === 'private' || value === 'meta' || value === 'public';
}

function isRole(value: unknown): value is Role {
  return value === 'owner' || value === 'admin' || value === 'member';
}

export class GroupStore implements Store {
  readonly registry: Registry;
  readonly kernel: Kernel;

  private readonly root: string;
  private readonly index: DatabaseSync;
  private readonly pendingCreates = new Map<StoreFd, string>();
  private readonly pendingInvites = new Map<StoreFd, string>();
  private readonly pendingMessages = new Map<StoreFd, string>();

  constructor(registry: Registry, kernel: Kernel, rootDir?: string) {
    this.registry = registry;
    this.kernel = kernel;
    this.root = rootDir ?? groupsDir();

    mkdirSync(this.root, { recursive: true });
    this.index = new DatabaseSync(path.join(this.root, 'index.db'));
    this.index.exec('PRAGMA journal_mode = WAL');
    this.index.exec(SCHEMA);
  }

  dispose(): void {
    try {
      this.index.close();
    } catch {
      /* 已经关掉就算了 */
    }
  }

  // ----- 存储

  private shard(gid: string): string {
    return createHash('sha256').update(gid).digest('hex').slice(0, 2);
  }

  private messagePath(gid: string): string {
    return path.join(this.root, this.shard(gid), `${gid}.db`);
  }

  private openMessageDb(
    gid: string,
    create: boolean,
  ): DatabaseSync | undefined {
    const file = this.messagePath(gid);
    if (!create && !existsSync(file)) return undefined;

    try {
      mkdirSync(path.dirname(file), { recursive: true });
      const db = new DatabaseSync(file);
      db.exec('PRAGMA journal_mode = WAL');
      db.exec(MESSAGE_SCHEMA);
      return db;
    } catch {
      return undefined;
    }
  }

  private group(gid: string): GroupRow | undefined {
    const row = this.index
      .prepare(
        'SELECT gid, path, name, owner, visibility, gxid FROM groups WHERE gid = ?',
      )
      .get(gid) as Record<string, unknown> | undefined;
    if (row === undefined) return undefined;
    const visibility = String(row['visibility']);
    if (!isVisibility(visibility)) return undefined;
    return {
      gid: String(row['gid']),
      path: String(row['path']),
      name: String(row['name'] ?? ''),
      owner: String(row['owner']),
      visibility,
      gxid: String(row['gxid'] ?? ''),
    };
  }

  private role(gid: string, uid: string): Role | undefined {
    const row = this.index
      .prepare('SELECT role FROM members WHERE gid = ? AND uid = ?')
      .get(gid, uid) as Record<string, unknown> | undefined;
    if (row === undefined) return undefined;
    const role = String(row['role']);
    return isRole(role) ? role : undefined;
  }

  private settings(gid: string): GroupSettings {
    const row = this.index
      .prepare('SELECT data FROM settings WHERE gid = ?')
      .get(gid) as Record<string, unknown> | undefined;
    if (row === undefined) return { join: defaultJoin() };

    const parsed = Bytes2JSON<GroupSettings>(
      Bytes.from(String(row['data'] ?? '')),
    );
    if (parsed === undefined || typeof parsed !== 'object')
      return { join: defaultJoin() };
    const join = parsed.join;
    return {
      join: {
        ownerAdd: join?.ownerAdd === true,
        invite: join?.invite === true,
        publicJoin: join?.publicJoin === true,
        apply: join?.apply === true,
      },
    };
  }

  private saveSettings(gid: string, settings: GroupSettings): void {
    this.index
      .prepare(
        'INSERT INTO settings (gid, data) VALUES (?, ?) ON CONFLICT(gid) DO UPDATE SET data = excluded.data',
      )
      .run(gid, JSON.stringify(settings));
  }

  private settingsView(group: GroupRow): SettingsView {
    return {
      visibility: group.visibility,
      join: this.settings(group.gid).join,
    };
  }

  private visible(group: GroupRow, role: Role | undefined): boolean {
    return role !== undefined || group.visibility !== 'private';
  }

  private memberVisible(group: GroupRow, role: Role | undefined): boolean {
    return role !== undefined || group.visibility === 'public';
  }

  private canManage(role: Role | undefined): boolean {
    return role === 'owner' || role === 'admin';
  }

  private runTransaction(fn: () => StoreResult<void>): StoreResult<void> {
    try {
      this.index.exec('BEGIN IMMEDIATE');
      const result = fn();
      if (!result.ok) {
        this.index.exec('ROLLBACK');
        return result;
      }
      this.index.exec('COMMIT');
      return result;
    } catch {
      try {
        this.index.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      return StoreResult.error('invalid argument');
    }
  }

  private createGroup(owner: string): StoreResult<string> {
    if (owner === '') return StoreResult.error('permission denied');

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const gid = nextId();
      try {
        this.index.exec('BEGIN IMMEDIATE');
        this.index
          .prepare(
            "INSERT INTO groups (gid, path, name, owner, visibility, gxid) VALUES (?, ?, '', ?, 'private', '')",
          )
          .run(gid, this.shard(gid), owner);
        this.index
          .prepare(
            "INSERT INTO members (gid, uid, role) VALUES (?, ?, 'owner')",
          )
          .run(gid, owner);
        this.index
          .prepare('INSERT INTO settings (gid, data) VALUES (?, ?)')
          .run(gid, JSON.stringify({ join: defaultJoin() }));
        this.index.exec('COMMIT');
        return StoreResult.ok(gid);
      } catch {
        try {
          this.index.exec('ROLLBACK');
        } catch {
          /* ignore */
        }
      }
    }
    return StoreResult.error('already exists');
  }

  private gidOf(gxid: string): string | undefined {
    if (gxid === '') return undefined;
    const row = this.index
      .prepare('SELECT gid FROM gid_index WHERE gxid = ?')
      .get(gxid) as Record<string, unknown> | undefined;
    return row === undefined ? undefined : String(row['gid']);
  }

  private validGxid(gid: string, gxid: string): boolean {
    if (gxid === '') return true;
    if (gxid.length < GXID_MIN) return false;
    const parsed = Path.of(gxid);
    if (parsed === undefined || parsed.length !== 1) return false;
    if (GROUP_FIELDS.has(gxid)) return false;

    const byGid = this.group(gxid);
    if (byGid !== undefined) return false;

    const row = this.index
      .prepare('SELECT gid FROM gid_index WHERE gxid = ?')
      .get(gxid) as Record<string, unknown> | undefined;
    return row === undefined || String(row['gid']) === gid;
  }

  private setGxid(gid: string, gxid: string): StoreResult<void> {
    if (!this.validGxid(gid, gxid))
      return StoreResult.error('invalid argument');

    return this.runTransaction(() => {
      try {
        this.index
          .prepare('UPDATE groups SET gxid = ? WHERE gid = ?')
          .run(gxid, gid);
        this.index.prepare('DELETE FROM gid_index WHERE gid = ?').run(gid);
        if (gxid !== '')
          this.index
            .prepare('INSERT INTO gid_index (gxid, gid) VALUES (?, ?)')
            .run(gxid, gid);
        return StoreResult.ok();
      } catch {
        return StoreResult.error('already exists');
      }
    });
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

  private addMember(gid: string, uid: string, role: Role): StoreResult<void> {
    if (role === 'owner') return StoreResult.error('permission denied');
    try {
      this.index
        .prepare(
          'INSERT INTO members (gid, uid, role) VALUES (?, ?, ?) ON CONFLICT(gid, uid) DO UPDATE SET role = excluded.role',
        )
        .run(gid, uid, role);
      return StoreResult.ok();
    } catch {
      return StoreResult.error('already exists');
    }
  }

  // ----- open

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const relative = path.relative;
    const key = relative.key();

    if (key === 'create') {
      if (options.write || !options.read || cred.uid === '')
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (key === 'discover') {
      if (options.write || !options.read || cred.uid === '')
        return StoreResult.error('permission denied');
      return this.newHandle('d', path, options, cred);
    }

    if (key.startsWith('gidof/')) {
      if (options.write || !options.read || cred.uid === '')
        return StoreResult.error('permission denied');
      if (relative.length !== 2) return StoreResult.error('not found');
      const gxid = relative.rest(1).key();
      if (this.gidOf(gxid) === undefined) return StoreResult.error('not found');
      return this.newHandle('f', path, options, cred);
    }

    if (key === '') {
      if (options.write || !options.read || cred.uid === '')
        return StoreResult.error('permission denied');
      return this.newHandle('d', path, options, cred);
    }

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const role = this.role(gid, cred.uid);
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') {
      if (!this.visible(group, role))
        return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', path, options, cred);
    }

    if (field === 'name' || field === 'gxid' || field === 'owner') {
      if (!this.visible(group, role))
        return StoreResult.error('permission denied');
      if (options.write && !this.canManage(role))
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'settings') {
      if (role === undefined) return StoreResult.error('permission denied');
      if (options.write && !this.canManage(role))
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'members') {
      if (!this.memberVisible(group, role))
        return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', path, options, cred);
    }

    if (field.startsWith('members/')) {
      if (!this.memberVisible(group, role))
        return StoreResult.error('permission denied');
      if (options.write && !this.canManage(role))
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'messages') {
      if (role === undefined) return StoreResult.error('permission denied');
      return this.newHandle('d', path, options, cred);
    }

    if (field.startsWith('messages/')) {
      if (role === undefined) return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'invites' || field.startsWith('invites/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      return this.newHandle(
        field === 'invites' ? 'd' : 'f',
        path,
        options,
        cred,
      );
    }

    if (field === 'applications' || field.startsWith('applications/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      return this.newHandle(
        field === 'applications' ? 'd' : 'f',
        path,
        options,
        cred,
      );
    }

    if (field === 'apply') {
      if (options.read || !options.write)
        return StoreResult.error('permission denied');
      if (role !== undefined) return StoreResult.error('already exists');
      if (!this.settings(gid).join.apply)
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'join') {
      if (options.read || !options.write)
        return StoreResult.error('permission denied');
      if (role !== undefined) return StoreResult.error('already exists');
      return this.newHandle('f', path, options, cred);
    }

    if (field === 'leave') {
      if (options.read || !options.write)
        return StoreResult.error('permission denied');
      if (role === undefined || role === 'owner')
        return StoreResult.error('permission denied');
      return this.newHandle('f', path, options, cred);
    }

    return StoreResult.error('not found');
  }

  // ----- read

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');

    const relative = handle.path.relative;
    const key = relative.key();

    if (key.startsWith('gidof/')) {
      if (handle.credential.uid === '')
        return StoreResult.error('permission denied');
      if (relative.length !== 2) return StoreResult.error('not found');
      const gid = this.gidOf(relative.rest(1).key());
      if (gid === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(gid), options));
    }

    if (key === 'create') {
      let gid = this.pendingCreates.get(fd);
      if (gid === undefined) {
        const created = this.createGroup(handle.credential.uid);
        if (!created.ok) return created;
        gid = created.value;
        this.pendingCreates.set(fd, gid);
      }
      return StoreResult.ok(Bytes.slice(JSON2Bytes({ gid }), options));
    }

    if (key === 'discover') return StoreResult.error('is a directory');

    if (key === '') return StoreResult.error('is a directory');

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const role = this.role(gid, handle.credential.uid);
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') return StoreResult.error('is a directory');

    if (field === 'name')
      return StoreResult.ok(Bytes.slice(Bytes.from(group.name), options));
    if (field === 'gxid')
      return StoreResult.ok(Bytes.slice(Bytes.from(group.gxid), options));
    if (field === 'owner')
      return StoreResult.ok(Bytes.slice(Bytes.from(group.owner), options));

    if (field === 'settings') {
      if (role === undefined) return StoreResult.error('permission denied');
      return StoreResult.ok(
        Bytes.slice(JSON2Bytes(this.settingsView(group)), options),
      );
    }

    if (field === 'members') {
      if (!this.memberVisible(group, role))
        return StoreResult.error('permission denied');
      return StoreResult.error('is a directory');
    }

    if (field.startsWith('members/')) {
      if (!this.memberVisible(group, role))
        return StoreResult.error('permission denied');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      const targetRole = this.role(gid, target);
      if (targetRole === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(targetRole), options));
    }

    if (field === 'messages' || field.startsWith('messages/')) {
      if (role === undefined) return StoreResult.error('permission denied');

      if (field === 'messages') {
        const pending = this.pendingMessages.get(fd);
        if (pending !== undefined)
          return StoreResult.ok(
            Bytes.slice(JSON2Bytes({ mid: pending }), options),
          );
        return StoreResult.error('is a directory');
      }

      const mid = rest.rest(1).at(0);
      if (mid === undefined) return StoreResult.error('not found');
      const db = this.openMessageDb(gid, false);
      if (db === undefined) return StoreResult.error('not found');
      try {
        const row = db
          .prepare('SELECT body FROM messages WHERE mid = ?')
          .get(mid) as Record<string, unknown> | undefined;
        if (row === undefined) return StoreResult.error('not found');
        return StoreResult.ok(
          Bytes.slice(Bytes.from(String(row['body'] ?? '')), options),
        );
      } finally {
        db.close();
      }
    }

    if (field === 'invites') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const code = this.pendingInvites.get(fd);
      if (code !== undefined)
        return StoreResult.ok(Bytes.slice(JSON2Bytes({ code }), options));
      return StoreResult.error('is a directory');
    }

    if (field.startsWith('invites/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const code = rest.rest(1).at(0);
      if (code === undefined) return StoreResult.error('not found');
      const row = this.index
        .prepare(
          'SELECT role, created_by FROM invites WHERE gid = ? AND code = ?',
        )
        .get(gid, code) as Record<string, unknown> | undefined;
      if (row === undefined) return StoreResult.error('not found');
      return StoreResult.ok(
        Bytes.slice(
          JSON2Bytes({
            code,
            role: String(row['role']),
            createdBy: String(row['created_by']),
          }),
          options,
        ),
      );
    }

    if (field === 'applications') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      return StoreResult.error('is a directory');
    }

    if (field.startsWith('applications/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      const row = this.index
        .prepare('SELECT status FROM applications WHERE gid = ? AND uid = ?')
        .get(gid, target) as Record<string, unknown> | undefined;
      if (row === undefined) return StoreResult.error('not found');
      return StoreResult.ok(
        Bytes.slice(Bytes.from(String(row['status'])), options),
      );
    }

    return StoreResult.error('permission denied');
  }

  // ----- write

  async write(
    fd: StoreFd,
    data: Bytes,
    _options: WriteOptions,
  ): Promise<StoreResult<void>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.write) return StoreResult.error('permission denied');

    const relative = handle.path.relative;
    const key = relative.key();
    if (key === 'create' || key === 'discover' || key === '')
      return StoreResult.error('permission denied');

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const role = this.role(gid, handle.credential.uid);
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === 'name') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const text = Bytes.to(data);
      return this.runTransaction(() => {
        this.index
          .prepare('UPDATE groups SET name = ? WHERE gid = ?')
          .run(text, gid);
        return StoreResult.ok();
      });
    }

    if (field === 'gxid') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      return this.setGxid(gid, Bytes.to(data));
    }

    if (field === 'settings') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const payload = Bytes2JSON<Record<string, unknown>>(data);
      if (payload === undefined || typeof payload !== 'object')
        return StoreResult.error('invalid argument');

      const nextVisibility = payload['visibility'];
      if (nextVisibility !== undefined && !isVisibility(nextVisibility))
        return StoreResult.error('invalid argument');

      const nextJoin = payload['join'];
      if (nextJoin !== undefined && typeof nextJoin !== 'object')
        return StoreResult.error('invalid argument');

      const current = this.settings(gid);
      const join = { ...current.join };
      if (nextJoin !== undefined) {
        const record = nextJoin as Record<string, unknown>;
        if (record['ownerAdd'] !== undefined)
          join.ownerAdd = record['ownerAdd'] === true;
        if (record['invite'] !== undefined)
          join.invite = record['invite'] === true;
        if (record['publicJoin'] !== undefined)
          join.publicJoin = record['publicJoin'] === true;
        if (record['apply'] !== undefined)
          join.apply = record['apply'] === true;
      }

      return this.runTransaction(() => {
        if (nextVisibility !== undefined)
          this.index
            .prepare('UPDATE groups SET visibility = ? WHERE gid = ?')
            .run(nextVisibility, gid);
        this.saveSettings(gid, { join });
        return StoreResult.ok();
      });
    }

    if (field === 'owner') {
      if (role !== 'owner') return StoreResult.error('permission denied');
      const payload = Bytes2JSON<Record<string, unknown>>(data);
      const target = payload?.['uid'];
      if (typeof target !== 'string')
        return StoreResult.error('invalid argument');
      if (this.role(gid, target) === undefined)
        return StoreResult.error('not found');
      if (target === group.owner) return StoreResult.error('already exists');

      return this.runTransaction(() => {
        this.index
          .prepare(
            "UPDATE members SET role = 'admin' WHERE gid = ? AND uid = ?",
          )
          .run(gid, group.owner);
        this.index
          .prepare(
            "UPDATE members SET role = 'owner' WHERE gid = ? AND uid = ?",
          )
          .run(gid, target);
        this.index
          .prepare('UPDATE groups SET owner = ? WHERE gid = ?')
          .run(target, gid);
        return StoreResult.ok();
      });
    }

    if (field.startsWith('members/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      if (!this.settings(gid).join.ownerAdd)
        return StoreResult.error('permission denied');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');

      const payload = Bytes2JSON<Record<string, unknown>>(data);
      const rawRole = payload?.['role'];
      if (rawRole !== undefined && !isRole(rawRole))
        return StoreResult.error('invalid argument');
      const memberRole: Role = rawRole === undefined ? 'member' : rawRole;
      if (memberRole === 'owner') return StoreResult.error('permission denied');

      const existing = this.role(gid, target);
      if (role === 'admin') {
        if (memberRole === 'admin')
          return StoreResult.error('permission denied');
        if (existing === 'admin' || existing === 'owner')
          return StoreResult.error('permission denied');
      }

      return this.runTransaction(() => {
        return this.addMember(gid, target, memberRole);
      });
    }

    if (field === 'messages') {
      if (role === undefined) return StoreResult.error('permission denied');
      const payload = Bytes2JSON<Record<string, unknown>>(data);
      const body = payload?.['body'];
      if (typeof body !== 'string')
        return StoreResult.error('invalid argument');

      const mid = nextId();
      const db = this.openMessageDb(gid, true);
      if (db === undefined) return StoreResult.error('invalid argument');
      try {
        db.prepare(
          'INSERT INTO messages (mid, sender, body) VALUES (?, ?, ?)',
        ).run(mid, handle.credential.uid, body);
        this.pendingMessages.set(fd, mid);
        return StoreResult.ok();
      } catch {
        return StoreResult.error('invalid argument');
      } finally {
        db.close();
      }
    }

    if (field.startsWith('messages/'))
      return StoreResult.error('permission denied');

    if (field === 'invites') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      if (!this.settings(gid).join.invite)
        return StoreResult.error('permission denied');

      const payload = Bytes2JSON<Record<string, unknown>>(data);
      const rawRole = payload?.['role'];
      if (rawRole !== undefined && !isRole(rawRole))
        return StoreResult.error('invalid argument');
      const inviteRole: Role = rawRole === undefined ? 'member' : rawRole;
      if (inviteRole === 'owner') return StoreResult.error('permission denied');
      if (role === 'admin' && inviteRole === 'admin')
        return StoreResult.error('permission denied');

      const code = nextId();
      const result = this.runTransaction(() => {
        try {
          this.index
            .prepare(
              'INSERT INTO invites (gid, code, role, created_by) VALUES (?, ?, ?, ?)',
            )
            .run(gid, code, inviteRole, handle.credential.uid);
          return StoreResult.ok();
        } catch {
          return StoreResult.error('already exists');
        }
      });
      if (result.ok) this.pendingInvites.set(fd, code);
      return result;
    }

    if (field.startsWith('invites/'))
      return StoreResult.error('permission denied');

    if (field.startsWith('applications/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      const payload = Bytes2JSON<Record<string, unknown>>(data);
      const status = payload?.['status'];
      if (status !== 'approved' && status !== 'rejected')
        return StoreResult.error('invalid argument');

      return this.runTransaction(() => {
        this.index
          .prepare(
            'INSERT INTO applications (gid, uid, status) VALUES (?, ?, ?) ON CONFLICT(gid, uid) DO UPDATE SET status = excluded.status',
          )
          .run(gid, target, status);
        if (status === 'approved') {
          const added = this.addMember(gid, target, 'member');
          if (!added.ok) return added;
        }
        return StoreResult.ok();
      });
    }

    if (field === 'apply') {
      if (role !== undefined) return StoreResult.error('already exists');
      if (!this.settings(gid).join.apply)
        return StoreResult.error('permission denied');
      return this.runTransaction(() => {
        this.index
          .prepare(
            "INSERT INTO applications (gid, uid, status) VALUES (?, ?, 'pending') ON CONFLICT(gid, uid) DO UPDATE SET status = 'pending'",
          )
          .run(gid, handle.credential.uid);
        return StoreResult.ok();
      });
    }

    if (field === 'join') {
      if (role !== undefined) return StoreResult.error('already exists');
      const payload = Bytes2JSON<Record<string, unknown>>(data);
      const code = payload?.['code'];
      if (code !== undefined && typeof code !== 'string')
        return StoreResult.error('invalid argument');

      if (typeof code === 'string') {
        const row = this.index
          .prepare('SELECT role FROM invites WHERE gid = ? AND code = ?')
          .get(gid, code) as Record<string, unknown> | undefined;
        if (row === undefined) return StoreResult.error('permission denied');
        const inviteRole = String(row['role']);
        if (!isRole(inviteRole) || inviteRole === 'owner')
          return StoreResult.error('permission denied');

        return this.runTransaction(() => {
          this.index
            .prepare('DELETE FROM invites WHERE gid = ? AND code = ?')
            .run(gid, code);
          return this.addMember(gid, handle.credential.uid, inviteRole);
        });
      }

      if (!this.settings(gid).join.publicJoin)
        return StoreResult.error('permission denied');
      if (group.visibility === 'private')
        return StoreResult.error('permission denied');

      return this.runTransaction(() => {
        return this.addMember(gid, handle.credential.uid, 'member');
      });
    }

    if (field === 'leave') {
      if (role === undefined || role === 'owner')
        return StoreResult.error('permission denied');
      return this.runTransaction(() => {
        this.index
          .prepare('DELETE FROM members WHERE gid = ? AND uid = ?')
          .run(gid, handle.credential.uid);
        return StoreResult.ok();
      });
    }

    return StoreResult.error('permission denied');
  }

  // ----- readdir

  async readdir(
    fd: StoreFd,
    options: ReadDirOptions,
  ): Promise<StoreResult<string[]>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');

    const relative = handle.path.relative;
    const key = relative.key();

    if (key === '') {
      const rows = this.index
        .prepare('SELECT gid FROM members WHERE uid = ? ORDER BY gid')
        .all(handle.credential.uid) as Record<string, unknown>[];
      return StoreResult.ok(
        readdirPage(
          rows.map((row) => String(row['gid'])),
          options,
        ),
      );
    }

    if (key === 'discover') {
      const rows = this.index
        .prepare(
          "SELECT gid FROM groups WHERE visibility <> 'private' ORDER BY gid",
        )
        .all() as Record<string, unknown>[];
      return StoreResult.ok(
        readdirPage(
          rows.map((row) => String(row['gid'])),
          options,
        ),
      );
    }

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const role = this.role(gid, handle.credential.uid);
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') {
      if (!this.visible(group, role))
        return StoreResult.error('permission denied');
      const fields = ['name', 'gxid', 'owner'];
      if (role !== undefined) fields.push('settings', 'messages');
      if (this.memberVisible(group, role)) fields.push('members');
      if (this.canManage(role)) fields.push('invites', 'applications');
      return StoreResult.ok(readdirPage(fields, options));
    }

    if (field === 'members') {
      if (!this.memberVisible(group, role))
        return StoreResult.error('permission denied');
      const rows = this.index
        .prepare('SELECT uid FROM members WHERE gid = ? ORDER BY uid')
        .all(gid) as Record<string, unknown>[];
      return StoreResult.ok(
        readdirPage(
          rows.map((row) => String(row['uid'])),
          options,
        ),
      );
    }

    if (field === 'messages') {
      if (role === undefined) return StoreResult.error('permission denied');
      const db = this.openMessageDb(gid, false);
      if (db === undefined) return StoreResult.ok([]);
      try {
        const limit = Math.max(0, Math.trunc(options.limit));
        const offset = Math.max(0, Math.trunc(options.offset));
        const rows = db
          .prepare('SELECT mid FROM messages ORDER BY mid LIMIT ? OFFSET ?')
          .all(limit, offset) as Record<string, unknown>[];
        return StoreResult.ok(rows.map((row) => String(row['mid'])));
      } finally {
        db.close();
      }
    }

    if (field === 'invites') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const rows = this.index
        .prepare('SELECT code FROM invites WHERE gid = ? ORDER BY code')
        .all(gid) as Record<string, unknown>[];
      return StoreResult.ok(
        readdirPage(
          rows.map((row) => String(row['code'])),
          options,
        ),
      );
    }

    if (field === 'applications') {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const rows = this.index
        .prepare('SELECT uid FROM applications WHERE gid = ? ORDER BY uid')
        .all(gid) as Record<string, unknown>[];
      return StoreResult.ok(
        readdirPage(
          rows.map((row) => String(row['uid'])),
          options,
        ),
      );
    }

    return StoreResult.error('not a directory');
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    this.pendingCreates.delete(fd);
    this.pendingInvites.delete(fd);
    this.pendingMessages.delete(fd);
    return this.registry.unregisterHandle(fd);
  }

  // ----- 目录

  async mkdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  async rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    if (path.relative.length !== 1)
      return StoreResult.error('permission denied');
    const gid = path.relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (group.owner !== cred.uid) return StoreResult.error('permission denied');

    const result = this.runTransaction(() => {
      this.index.prepare('DELETE FROM members WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM settings WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM invites WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM applications WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM gid_index WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM groups WHERE gid = ?').run(gid);
      return StoreResult.ok();
    });

    if (result.ok) {
      try {
        const file = this.messagePath(gid);
        rmSync(file, { force: true });
        rmSync(`${file}-wal`, { force: true });
        rmSync(`${file}-shm`, { force: true });
      } catch {
        /* best effort */
      }
    }
    return result;
  }

  async rename(
    _cred: Credential,
    _from: StorePath,
    _to: StorePath,
  ): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  async unlink(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const relative = path.relative;
    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const role = this.role(gid, cred.uid);
    const rest = relative.rest(1);
    const field = rest.key();

    if (field.startsWith('members/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      if (target === group.owner) return StoreResult.error('permission denied');
      const targetRole = this.role(gid, target);
      if (targetRole === undefined) return StoreResult.error('not found');
      if (role === 'admin' && targetRole !== 'member')
        return StoreResult.error('permission denied');

      return this.runTransaction(() => {
        this.index
          .prepare('DELETE FROM members WHERE gid = ? AND uid = ?')
          .run(gid, target);
        return StoreResult.ok();
      });
    }

    if (field.startsWith('invites/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      const code = rest.rest(1).at(0);
      if (code === undefined) return StoreResult.error('not found');
      return this.runTransaction(() => {
        this.index
          .prepare('DELETE FROM invites WHERE gid = ? AND code = ?')
          .run(gid, code);
        return StoreResult.ok();
      });
    }

    return StoreResult.error('permission denied');
  }

  async getattr(
    cred: Credential,
    path: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    const relative = path.relative;
    const key = relative.key();

    if (key.startsWith('gidof/')) {
      if (cred.uid === '') return StoreResult.error('permission denied');
      if (relative.length !== 2) return StoreResult.error('not found');
      const gid = this.gidOf(relative.rest(1).key());
      if (gid === undefined) return StoreResult.error('not found');
      return StoreResult.ok({ type: 'f', size: Bytes.from(gid).length });
    }

    if (key === 'create') return StoreResult.ok({ type: 'f', size: 0 });
    if (key === 'discover') return StoreResult.ok({ type: 'd', size: 0 });
    if (key === '') return StoreResult.ok({ type: 'd', size: 0 });

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const role = this.role(gid, cred.uid);
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') {
      if (!this.visible(group, role))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }

    if (
      field === 'members' ||
      field === 'messages' ||
      field === 'invites' ||
      field === 'applications'
    ) {
      if (field === 'members' && !this.memberVisible(group, role))
        return StoreResult.error('permission denied');
      if (field === 'messages' && role === undefined)
        return StoreResult.error('permission denied');
      if (
        (field === 'invites' || field === 'applications') &&
        !this.canManage(role)
      )
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }

    if (field === 'name' || field === 'gxid' || field === 'owner') {
      if (!this.visible(group, role))
        return StoreResult.error('permission denied');
      const value =
        field === 'name'
          ? group.name
          : field === 'gxid'
            ? group.gxid
            : group.owner;
      return StoreResult.ok({ type: 'f', size: Bytes.from(value).length });
    }
    if (field === 'settings') {
      if (role === undefined) return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }

    if (field.startsWith('members/')) {
      if (!this.memberVisible(group, role))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    if (field.startsWith('messages/')) {
      if (role === undefined) return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    if (field.startsWith('invites/') || field.startsWith('applications/')) {
      if (!this.canManage(role)) return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }

    return StoreResult.error('not found');
  }
}

/**
 * 账号被删除时，从群 index 里清掉成员和申请；群和消息保留。
 * GroupStore 可能还没挂载，所以 index.db 不存在时静默返回。
 */
export function removeAccountFromGroups(uid: string, rootDir?: string): void {
  const root = rootDir ?? groupsDir();
  const file = path.join(root, 'index.db');
  if (!existsSync(file)) return;

  try {
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA journal_mode = WAL');
      db.prepare('DELETE FROM members WHERE uid = ?').run(uid);
      db.prepare('DELETE FROM applications WHERE uid = ?').run(uid);
    } finally {
      db.close();
    }
  } catch {
    /* best effort */
  }
}
