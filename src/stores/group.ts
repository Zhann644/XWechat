import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from '@kernel/sqlite';
import { monotonicFactory } from 'ulid';
import { fd as fdTable, storesConfig } from '@stores/runtime';
import { Credential } from '@utils/cred';
import { Path } from '@utils/path';
import { StoreHandle } from '@std/fd';
import { StoreRouter } from '@std/route';
import { readdirPage } from '@utils/pagination';
import {
  GROUP_PERMISSIONS,
  type GroupPermission,
} from '@shared/group-contract';
import {
  Bytes,
  Kernel,
  ReadDirOptions,
  ReadOptions,
  Store,
  StoreFd,
  StoreOptions,
  StorePath,
  StoreResult,
  StoreStat,
  StoreType,
  WatchOptions,
  WriteOptions,
} from '@kernel';

/**
 * 群 store：`/group`。
 *
 * - index.db 管 groups / members / settings / invites / applications / gid_index；
 * - 每群消息库懒创建；
 * - 角色权限表存在 settings 里，owner 行锁定；
 * - 未加入者使用 nonMemberRole；
 * - members 不能直接创建，只能邀请兑换或申请通过；
 * - 节点读写全部走数据驱动路由表，读模型不返回 JSON；
 * - write 没有业务返回值，gid/code/mid 通过同一 fd read。
 *
 * 这是当前 GroupStore 实现；src/stores/group.ts 只是兼容出口。
 */

type Permission = GroupPermission;

type Role = {
  rank: number;
  permissions: Permission[];
};

type GroupSettings = {
  roles: Record<string, Role>;
  memberRole: string;
  nonMemberRole: string;
  formerOwnerRole: string;
};

type Visibility = 'private' | 'public';

type GroupRow = {
  gid: string;
  path: string;
  name: string;
  owner: string;
  visibility: Visibility;
  gxid: string;
};

const nextId = monotonicFactory();
const GXID_MIN = 11;
const INVITE_TTL = 24 * 60 * 60 * 1000;
const OWNER = 'owner';
const VISITOR = 'visitor';
const MEMBER = 'member';
const ADMIN = 'admin';
const BUILTIN_ROLES = new Set([OWNER, ADMIN, MEMBER, VISITOR]);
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
]);

const ALL_PERMISSIONS = GROUP_PERMISSIONS;

const PERMISSIONS = new Set<string>(ALL_PERMISSIONS);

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
  created_by TEXT NOT NULL,
  expires_at INTEGER NOT NULL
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
  body BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
`;

export class GroupStore implements Store {
  private readonly root: string;
  private readonly index: DatabaseSync;
  private readonly pendingCreates = new Map<StoreFd, string>();
  private readonly pendingInvites = new Map<StoreFd, string>();
  private readonly pendingMessages = new Map<StoreFd, string>();
  private readonly router = new StoreRouter();

  constructor(private readonly kernel: Kernel) {
    this.root = storesConfig().groupsDir;

    mkdirSync(this.root, { recursive: true });
    this.index = new DatabaseSync(path.join(this.root, 'index.db'));
    this.index.exec('PRAGMA journal_mode = WAL');
    this.index.exec(SCHEMA);
    this.registerRoutes();
  }

  dispose(): void {
    try {
      this.index.close();
    } catch {
      /* ignore */
    }
  }

  // ----- settings / roles

  private role(rank: number, permissions: readonly Permission[]): Role {
    return { rank, permissions: [...permissions] };
  }

  private presetRoles(): Record<string, Role> {
    return {
      owner: this.role(1000, ALL_PERMISSIONS),
      admin: this.role(100, [
        'group.read',
        'group.editName',
        'group.editGxid',
        'group.readSettings',
        'group.editSettings',
        'members.read',
        'members.manage',
        'members.write',
        'members.leave',
        'messages.read',
        'messages.write',
        'invites.manage',
        'applications.read',
        'applications.manage',
      ]),
      member: this.role(10, [
        'group.read',
        'group.readSettings',
        'members.read',
        'members.leave',
        'messages.read',
        'messages.write',
      ]),
      visitor: this.role(0, ['group.read', 'members.read']),
    };
  }

  private defaultSettings(): GroupSettings {
    return {
      roles: this.presetRoles(),
      memberRole: MEMBER,
      nonMemberRole: VISITOR,
      formerOwnerRole: ADMIN,
    };
  }

  private isVisibility(value: unknown): value is Visibility {
    return value === 'private' || value === 'public';
  }

  private isPermission(value: unknown): value is Permission {
    return typeof value === 'string' && PERMISSIONS.has(value);
  }

  private parseRole(value: unknown): Role | undefined {
    if (value === undefined || typeof value !== 'object') return undefined;
    const record = value as Record<string, unknown>;
    const rank = record['rank'];
    const permissions = record['permissions'];
    if (typeof rank !== 'number' || !Number.isInteger(rank)) return undefined;
    if (rank < 0 || rank > 1000) return undefined;
    if (!Array.isArray(permissions)) return undefined;
    if (!permissions.every((permission) => this.isPermission(permission)))
      return undefined;
    return {
      rank,
      permissions: [...new Set(permissions)],
    };
  }

  private validRoleName(name: string): boolean {
    if (name === '' || name === OWNER) return false;
    const parsed = Path.of(name);
    return parsed !== undefined && parsed.length === 1;
  }

  private normalizeSettings(value: unknown): GroupSettings {
    const defaults = this.defaultSettings();
    if (value === undefined || typeof value !== 'object') return defaults;
    const record = value as Record<string, unknown>;
    const rawRoles = record['roles'];
    const roles =
      rawRoles !== undefined && typeof rawRoles === 'object'
        ? { ...defaults.roles }
        : defaults.roles;

    if (rawRoles !== undefined && typeof rawRoles === 'object')
      for (const [name, rawRole] of Object.entries(
        rawRoles as Record<string, unknown>,
      )) {
        const parsed = this.parseRole(rawRole);
        if (parsed !== undefined && this.validRoleName(name))
          roles[name] = parsed;
      }

    // owner 行永远来自预设；预设名字不允许被删除。
    roles[OWNER] = this.role(1000, ALL_PERMISSIONS);
    for (const name of [ADMIN, MEMBER, VISITOR]) {
      const preset = defaults.roles[name];
      if (preset !== undefined && roles[name] === undefined)
        roles[name] = preset;
    }

    const memberRole =
      typeof record['memberRole'] === 'string' &&
      record['memberRole'] !== OWNER &&
      roles[record['memberRole']] !== undefined &&
      record['memberRole'] !== VISITOR
        ? record['memberRole']
        : MEMBER;

    const nonMemberRole =
      typeof record['nonMemberRole'] === 'string' &&
      record['nonMemberRole'] !== OWNER &&
      roles[record['nonMemberRole']] !== undefined &&
      record['nonMemberRole'] !== memberRole
        ? record['nonMemberRole']
        : VISITOR;

    const formerOwnerRole =
      typeof record['formerOwnerRole'] === 'string' &&
      record['formerOwnerRole'] !== OWNER &&
      roles[record['formerOwnerRole']] !== undefined &&
      record['formerOwnerRole'] !== nonMemberRole
        ? record['formerOwnerRole']
        : ADMIN;

    return { roles, memberRole, nonMemberRole, formerOwnerRole };
  }

  // ----- storage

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
    if (!this.isVisibility(visibility)) return undefined;
    return {
      gid: String(row['gid']),
      path: String(row['path']),
      name: String(row['name'] ?? ''),
      owner: String(row['owner']),
      visibility,
      gxid: String(row['gxid'] ?? ''),
    };
  }

  private roleOf(gid: string, uid: string): string | undefined {
    const row = this.index
      .prepare('SELECT role FROM members WHERE gid = ? AND uid = ?')
      .get(gid, uid) as Record<string, unknown> | undefined;
    return row === undefined ? undefined : String(row['role']);
  }

  private settings(gid: string): GroupSettings {
    const row = this.index
      .prepare('SELECT data FROM settings WHERE gid = ?')
      .get(gid) as Record<string, unknown> | undefined;
    if (row === undefined) return this.defaultSettings();
    try {
      return this.normalizeSettings(JSON.parse(String(row['data'] ?? '')));
    } catch {
      return this.defaultSettings();
    }
  }

  private saveSettings(gid: string, settings: GroupSettings): void {
    this.index
      .prepare(
        'INSERT INTO settings (gid, data) VALUES (?, ?) ON CONFLICT(gid) DO UPDATE SET data = excluded.data',
      )
      .run(gid, JSON.stringify(settings));
  }

  private permissionsOf(gid: string, uid: string): Permission[] {
    const group = this.group(gid);
    if (group === undefined) return [];
    if (uid === group.owner) return [...ALL_PERMISSIONS];

    const settings = this.settings(gid);
    const roleName = this.roleOf(gid, uid) ?? settings.nonMemberRole;
    return settings.roles[roleName]?.permissions ?? [];
  }

  private can(gid: string, uid: string, permission: Permission): boolean {
    return this.permissionsOf(gid, uid).includes(permission);
  }

  private actorRank(gid: string, uid: string): number {
    const group = this.group(gid);
    if (group === undefined) return 0;
    if (uid === group.owner) return 1000;
    const settings = this.settings(gid);
    const roleName = this.roleOf(gid, uid) ?? settings.nonMemberRole;
    return settings.roles[roleName]?.rank ?? 0;
  }

  private canAssignRole(gid: string, actor: string, roleName: string): boolean {
    const group = this.group(gid);
    if (group === undefined) return false;
    const settings = this.settings(gid);
    const def = settings.roles[roleName];
    if (def === undefined) return false;
    if (roleName === OWNER || roleName === settings.nonMemberRole) return false;
    if (actor === group.owner) return true;
    if (!this.can(gid, actor, 'members.write')) return false;
    return def.rank < this.actorRank(gid, actor);
  }

  private canManageMember(gid: string, actor: string, target: string): boolean {
    const group = this.group(gid);
    if (group === undefined || target === group.owner) return false;
    if (actor === group.owner) return true;
    if (!this.can(gid, actor, 'members.manage')) return false;
    const targetRole = this.roleOf(gid, target);
    if (targetRole === undefined) return false;
    const settings = this.settings(gid);
    const targetRank = settings.roles[targetRole]?.rank ?? 0;
    return targetRank < this.actorRank(gid, actor);
  }

  private canWriteMemberRole(
    gid: string,
    actor: string,
    target: string,
    nextRole: string,
  ): boolean {
    const group = this.group(gid);
    if (group === undefined || target === group.owner) return false;
    const targetRole = this.roleOf(gid, target);
    if (targetRole === undefined) return false;
    if (actor === group.owner) return this.canAssignRole(gid, actor, nextRole);
    if (!this.canAssignRole(gid, actor, nextRole)) return false;
    const settings = this.settings(gid);
    return (settings.roles[targetRole]?.rank ?? 0) < this.actorRank(gid, actor);
  }

  private canManageRole(gid: string, actor: string, name: string): boolean {
    const group = this.group(gid);
    if (group === undefined) return false;
    const settings = this.settings(gid);
    const role = settings.roles[name];
    if (role === undefined) return false;
    if (actor === group.owner) return true;
    if (!this.can(gid, actor, 'roles.manage')) return false;
    if (role.rank >= this.actorRank(gid, actor)) return false;
    return role.permissions.every((permission) =>
      this.can(gid, actor, permission),
    );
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
          .run(gid, JSON.stringify(this.defaultSettings()));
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
    if (this.group(gxid) !== undefined) return false;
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
    storePath: StorePath,
    options: StoreOptions,
    credential: Credential,
  ): Promise<StoreResult<StoreFd>> {
    const handle = StoreHandle.create(
      fdTable,
      type,
      storePath,
      options,
      credential,
    );
    return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
  }

  /** 群内普通字段：读/写分别检查一个权限。 */
  private async openGroupField(
    cred: Credential,
    storePath: StorePath,
    options: StoreOptions,
    gid: string,
    readPermission: Permission,
    writePermission: Permission,
    type: StoreType = 'f',
  ): Promise<StoreResult<StoreFd>> {
    if (this.group(gid) === undefined) return StoreResult.error('not found');
    if (options.write && !this.can(gid, cred.uid, writePermission))
      return StoreResult.error('permission denied');

    if (options.read && !this.can(gid, cred.uid, readPermission))
      return StoreResult.error('permission denied');

    if (!options.read && !options.write)
      return StoreResult.error('permission denied');

    return this.newHandle(type, storePath, options, cred);
  }

  private stat(type: StoreType, size = 0): StoreResult<StoreStat> {
    return StoreResult.ok({ type, size });
  }

  private statText(value: string): StoreResult<StoreStat> {
    return this.stat('f', Bytes.from(value).length);
  }

  private async withHandle<T>(
    fd: StoreFd,
    fn: (handle: StoreHandle) => StoreResult<T> | Promise<StoreResult<T>>,
  ): Promise<StoreResult<T>> {
    const handle = fdTable.get(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    return fn(handle);
  }

  private pruneInvites(gid: string): void {
    this.index
      .prepare('DELETE FROM invites WHERE gid = ? AND expires_at <= ?')
      .run(gid, Date.now());
  }

  private invite(
    gid: string,
    code: string,
  ): Record<string, unknown> | undefined {
    const row = this.index
      .prepare(
        'SELECT code, created_by, expires_at FROM invites WHERE gid = ? AND code = ?',
      )
      .get(gid, code) as Record<string, unknown> | undefined;
    if (row === undefined) return undefined;
    if (Number(row['expires_at']) <= Date.now()) {
      this.index
        .prepare('DELETE FROM invites WHERE gid = ? AND code = ?')
        .run(gid, code);
      return undefined;
    }
    return row;
  }

  private application(
    gid: string,
    uid: string,
  ): Record<string, unknown> | undefined {
    return this.index
      .prepare('SELECT status FROM applications WHERE gid = ? AND uid = ?')
      .get(gid, uid) as Record<string, unknown> | undefined;
  }

  private message(
    gid: string,
    mid: string,
  ): Record<string, unknown> | undefined {
    const db = this.openMessageDb(gid, false);
    if (db === undefined) return undefined;
    try {
      return db
        .prepare(
          'SELECT mid, sender, body, created_at FROM messages WHERE mid = ?',
        )
        .get(mid) as Record<string, unknown> | undefined;
    } finally {
      db.close();
    }
  }

  private bodyOf(row: Record<string, unknown>): Bytes {
    const body = row['body'];
    if (body instanceof Uint8Array) return body;
    if (typeof body === 'string') return Bytes.from(body);
    return Bytes.empty;
  }

  private readSettingsField(
    gid: string,
    field: 'memberRole' | 'nonMemberRole' | 'formerOwnerRole',
    options: ReadOptions,
  ): StoreResult<Bytes> {
    if (this.group(gid) === undefined) return StoreResult.error('not found');
    return StoreResult.ok(
      Bytes.slice(Bytes.from(this.settings(gid)[field]), options),
    );
  }

  private readMessageField(
    gid: string,
    mid: string,
    field: 'sender' | 'createdAt',
    options: ReadOptions,
  ): StoreResult<Bytes> {
    const row = this.message(gid, mid);
    if (row === undefined) return StoreResult.error('not found');
    const value =
      field === 'sender' ? String(row['sender']) : String(row['created_at']);
    return StoreResult.ok(Bytes.slice(Bytes.from(value), options));
  }

  private readInviteField(
    gid: string,
    code: string,
    field: 'createdBy' | 'expiresAt',
    options: ReadOptions,
  ): StoreResult<Bytes> {
    const row = this.invite(gid, code);
    if (row === undefined) return StoreResult.error('not found');
    const value =
      field === 'createdBy'
        ? String(row['created_by'])
        : String(row['expires_at']);
    return StoreResult.ok(Bytes.slice(Bytes.from(value), options));
  }

  private statMessageField(
    cred: Credential,
    gid: string,
    mid: string,
    field: 'sender' | 'createdAt',
  ): StoreResult<StoreStat> {
    if (this.group(gid) === undefined) return StoreResult.error('not found');
    if (!this.can(gid, cred.uid, 'messages.read'))
      return StoreResult.error('permission denied');

    const row = this.message(gid, mid);
    if (row === undefined) return StoreResult.error('not found');
    return this.statText(
      field === 'sender' ? String(row['sender']) : String(row['created_at']),
    );
  }

  private statInviteField(
    cred: Credential,
    gid: string,
    code: string,
    field: 'createdBy' | 'expiresAt',
  ): StoreResult<StoreStat> {
    if (this.group(gid) === undefined) return StoreResult.error('not found');
    if (!this.can(gid, cred.uid, 'invites.manage'))
      return StoreResult.error('permission denied');

    const row = this.invite(gid, code);
    if (row === undefined) return StoreResult.error('not found');
    return this.statText(
      field === 'createdBy'
        ? String(row['created_by'])
        : String(row['expires_at']),
    );
  }

  // ----- domain helpers

  private updateText(
    gid: string,
    data: Bytes,
    options: WriteOptions,
  ): StoreResult<void> {
    return this.runTransaction(() => {
      const row = this.index
        .prepare('SELECT name FROM groups WHERE gid = ?')
        .get(gid) as Record<string, unknown> | undefined;
      if (row === undefined) return StoreResult.error('not found');
      const next = options.append
        ? String(row['name']) + Bytes.to(data)
        : Bytes.to(data);
      this.index
        .prepare('UPDATE groups SET name = ? WHERE gid = ?')
        .run(next, gid);
      return StoreResult.ok();
    });
  }

  private writeVisibility(gid: string, data: Bytes): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const next = Bytes.to(data);
    if (!this.isVisibility(next)) return StoreResult.error('invalid argument');
    return this.runTransaction(() => {
      this.index
        .prepare('UPDATE groups SET visibility = ? WHERE gid = ?')
        .run(next, gid);
      return StoreResult.ok();
    });
  }

  private writeMemberRoleSetting(
    gid: string,
    actor: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const next = Bytes.to(data);
    const settings = this.settings(gid);
    if (
      next === OWNER ||
      next === settings.nonMemberRole ||
      settings.roles[next] === undefined
    )
      return StoreResult.error('invalid argument');

    if (!this.canAssignRole(gid, actor, next))
      return StoreResult.error('permission denied');

    settings.memberRole = next;
    return this.runTransaction(() => {
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private writeNonMemberRole(
    gid: string,
    actor: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (actor !== group.owner) return StoreResult.error('permission denied');

    const next = Bytes.to(data);
    const settings = this.settings(gid);
    if (
      next === OWNER ||
      next === settings.memberRole ||
      settings.roles[next] === undefined
    )
      return StoreResult.error('invalid argument');

    const used = this.index
      .prepare('SELECT 1 FROM members WHERE gid = ? AND role = ? LIMIT 1')
      .get(gid, next);
    if (used !== undefined) return StoreResult.error('already exists');

    settings.nonMemberRole = next;
    return this.runTransaction(() => {
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private writeFormerOwnerRole(
    gid: string,
    actor: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (actor !== group.owner) return StoreResult.error('permission denied');

    const next = Bytes.to(data);
    const settings = this.settings(gid);
    if (
      next === OWNER ||
      next === settings.nonMemberRole ||
      settings.roles[next] === undefined
    )
      return StoreResult.error('invalid argument');

    settings.formerOwnerRole = next;
    return this.runTransaction(() => {
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private renameRole(
    gid: string,
    actor: string,
    name: string,
    nextName: string,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const settings = this.settings(gid);
    const role = settings.roles[name];
    if (role === undefined) return StoreResult.error('not found');
    if (BUILTIN_ROLES.has(name)) return StoreResult.error('permission denied');
    if (!this.canManageRole(gid, actor, name))
      return StoreResult.error('permission denied');
    if (name === nextName) return StoreResult.error('invalid argument');
    if (!this.validRoleName(nextName))
      return StoreResult.error('invalid argument');
    if (settings.roles[nextName] !== undefined)
      return StoreResult.error('already exists');

    return this.runTransaction(() => {
      delete settings.roles[name];
      settings.roles[nextName] = role;
      if (settings.memberRole === name) settings.memberRole = nextName;
      if (settings.nonMemberRole === name) settings.nonMemberRole = nextName;
      if (settings.formerOwnerRole === name)
        settings.formerOwnerRole = nextName;
      this.index
        .prepare('UPDATE members SET role = ? WHERE gid = ? AND role = ?')
        .run(nextName, gid, name);
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private deleteRole(
    gid: string,
    actor: string,
    name: string,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const settings = this.settings(gid);
    if (settings.roles[name] === undefined)
      return StoreResult.error('not found');
    if (BUILTIN_ROLES.has(name)) return StoreResult.error('permission denied');
    if (!this.canManageRole(gid, actor, name))
      return StoreResult.error('permission denied');

    const used = this.index
      .prepare('SELECT 1 FROM members WHERE gid = ? AND role = ? LIMIT 1')
      .get(gid, name);
    if (
      used !== undefined ||
      settings.memberRole === name ||
      settings.nonMemberRole === name ||
      settings.formerOwnerRole === name
    )
      return StoreResult.error('directory not empty');

    return this.runTransaction(() => {
      delete settings.roles[name];
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private rankTaken(
    settings: GroupSettings,
    name: string,
    rank: number,
  ): boolean {
    for (const [roleName, def] of Object.entries(settings.roles)) {
      if (roleName === name || roleName === OWNER) continue;
      if (def.rank === rank) return true;
    }
    return false;
  }

  private writeRoleRank(
    gid: string,
    actor: string,
    name: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (name === OWNER) return StoreResult.error('permission denied');
    if (!this.validRoleName(name)) return StoreResult.error('invalid argument');

    const text = Bytes.to(data);
    const rank = Number(text);
    if (text === '' || !Number.isInteger(rank))
      return StoreResult.error('invalid argument');

    if (rank < 0 || rank >= 1000) return StoreResult.error('invalid argument');

    const settings = this.settings(gid);
    const existing = settings.roles[name];
    if (actor !== group.owner) {
      if (existing !== undefined) {
        if (existing.rank >= this.actorRank(gid, actor))
          return StoreResult.error('permission denied');

        if (
          !existing.permissions.every((permission) =>
            this.can(gid, actor, permission),
          )
        )
          return StoreResult.error('permission denied');
      }
      if (rank >= this.actorRank(gid, actor))
        return StoreResult.error('permission denied');
    }
    if (this.rankTaken(settings, name, rank))
      return StoreResult.error('invalid argument');

    if (existing === undefined)
      settings.roles[name] = { rank, permissions: [] };
    else existing.rank = rank;

    return this.runTransaction(() => {
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private addRolePermission(
    gid: string,
    actor: string,
    name: string,
    permission: string,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (name === OWNER) return StoreResult.error('permission denied');
    if (!this.validRoleName(name)) return StoreResult.error('invalid argument');

    if (!this.isPermission(permission))
      return StoreResult.error('invalid argument');

    const settings = this.settings(gid);
    const existing = settings.roles[name];
    if (existing === undefined) return StoreResult.error('not found');
    if (actor !== group.owner) {
      if (existing.rank >= this.actorRank(gid, actor))
        return StoreResult.error('permission denied');

      if (!existing.permissions.every((item) => this.can(gid, actor, item)))
        return StoreResult.error('permission denied');

      if (!this.can(gid, actor, permission))
        return StoreResult.error('permission denied');
    }

    if (!existing.permissions.includes(permission))
      existing.permissions.push(permission);

    return this.runTransaction(() => {
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private removeRolePermission(
    gid: string,
    actor: string,
    name: string,
    permission: string,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (name === OWNER) return StoreResult.error('permission denied');
    if (!this.validRoleName(name)) return StoreResult.error('invalid argument');

    if (!this.isPermission(permission))
      return StoreResult.error('invalid argument');

    const settings = this.settings(gid);
    const existing = settings.roles[name];
    if (existing === undefined) return StoreResult.error('not found');
    const remaining = existing.permissions.filter(
      (item) => item !== permission,
    );
    if (actor !== group.owner) {
      if (existing.rank >= this.actorRank(gid, actor))
        return StoreResult.error('permission denied');

      if (!remaining.every((item) => this.can(gid, actor, item)))
        return StoreResult.error('permission denied');
    }

    existing.permissions = remaining;
    return this.runTransaction(() => {
      this.saveSettings(gid, settings);
      return StoreResult.ok();
    });
  }

  private createMessage(
    gid: string,
    sender: string,
    data: Bytes,
  ): StoreResult<string> {
    const mid = nextId();
    const db = this.openMessageDb(gid, true);
    if (db === undefined) return StoreResult.error('invalid argument');
    try {
      db.prepare(
        'INSERT INTO messages (mid, sender, body, created_at) VALUES (?, ?, ?, ?)',
      ).run(mid, sender, Buffer.from(data), Date.now());
      this.kernel.publish(this, {
        kind: 'created',
        path: `${gid}/messages/${mid}`,
        at: Date.now(),
      });
      return StoreResult.ok(mid);
    } catch {
      return StoreResult.error('invalid argument');
    } finally {
      db.close();
    }
  }

  private createInvite(gid: string, creator: string): StoreResult<string> {
    const code = nextId();
    const result = this.runTransaction(() => {
      try {
        this.index
          .prepare(
            'INSERT INTO invites (gid, code, created_by, expires_at) VALUES (?, ?, ?, ?)',
          )
          .run(gid, code, creator, Date.now() + INVITE_TTL);
        return StoreResult.ok();
      } catch {
        return StoreResult.error('already exists');
      }
    });
    return result.ok ? StoreResult.ok(code) : result;
  }

  private removeMember(gid: string, uid: string): StoreResult<void> {
    return this.runTransaction(() => {
      this.index
        .prepare('DELETE FROM members WHERE gid = ? AND uid = ?')
        .run(gid, uid);
      return StoreResult.ok();
    });
  }

  private revokeInvite(gid: string, code: string): StoreResult<void> {
    return this.runTransaction(() => {
      this.index
        .prepare('DELETE FROM invites WHERE gid = ? AND code = ?')
        .run(gid, code);
      return StoreResult.ok();
    });
  }

  private removeApplication(gid: string, uid: string): StoreResult<void> {
    return this.runTransaction(() => {
      this.index
        .prepare('DELETE FROM applications WHERE gid = ? AND uid = ?')
        .run(gid, uid);
      return StoreResult.ok();
    });
  }

  private dissolveGroup(gid: string): StoreResult<void> {
    const result = this.runTransaction(() => {
      this.index.prepare('DELETE FROM members WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM settings WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM invites WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM applications WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM groups WHERE gid = ?').run(gid);
      this.index.prepare('DELETE FROM gid_index WHERE gid = ?').run(gid);
      return StoreResult.ok();
    });
    if (!result.ok) return result;

    try {
      rmSync(this.messagePath(gid), { force: true });
    } catch {
      /* ignore */
    }
    return StoreResult.ok();
  }

  private writeMember(
    gid: string,
    actor: string,
    target: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (target === group.owner) return StoreResult.error('permission denied');
    if (this.roleOf(gid, target) === undefined)
      return StoreResult.error('not found');

    if (target === actor) return StoreResult.error('permission denied');

    const nextRole = Bytes.to(data);
    const settings = this.settings(gid);
    if (settings.roles[nextRole] === undefined)
      return StoreResult.error('invalid argument');

    if (nextRole === OWNER || nextRole === settings.nonMemberRole)
      return StoreResult.error('permission denied');

    if (!this.canWriteMemberRole(gid, actor, target, nextRole))
      return StoreResult.error('permission denied');

    return this.runTransaction(() => {
      this.index
        .prepare('UPDATE members SET role = ? WHERE gid = ? AND uid = ?')
        .run(nextRole, gid, target);
      return StoreResult.ok();
    });
  }

  private redeemInvite(
    gid: string,
    actor: string,
    code: string,
  ): StoreResult<void> {
    return this.runTransaction(() => {
      // 事务内重新检查，保证一个 invite 只能兑换一次。
      if (this.roleOf(gid, actor) !== undefined)
        return StoreResult.error('already exists');

      if (this.invite(gid, code) === undefined)
        return StoreResult.error('not found');

      const currentSettings = this.settings(gid);
      const roleName = currentSettings.memberRole;
      if (currentSettings.roles[roleName] === undefined)
        return StoreResult.error('invalid argument');

      this.index
        .prepare('INSERT INTO members (gid, uid, role) VALUES (?, ?, ?)')
        .run(gid, actor, roleName);
      this.index
        .prepare('DELETE FROM invites WHERE gid = ? AND code = ?')
        .run(gid, code);
      return StoreResult.ok();
    });
  }

  private writeApplication(
    gid: string,
    actor: string,
    target: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const status = Bytes.to(data);

    if (target === actor) {
      if (this.roleOf(gid, actor) !== undefined)
        return StoreResult.error('already exists');

      if (status !== 'pending') return StoreResult.error('invalid argument');

      return this.runTransaction(() => {
        this.index
          .prepare(
            'INSERT INTO applications (gid, uid, status) VALUES (?, ?, ?) ON CONFLICT(gid, uid) DO UPDATE SET status = excluded.status',
          )
          .run(gid, target, 'pending');
        return StoreResult.ok();
      });
    }

    if (status !== 'approved' && status !== 'rejected')
      return StoreResult.error('invalid argument');

    if (this.application(gid, target) === undefined)
      return StoreResult.error('not found');

    return this.runTransaction(() => {
      if (status === 'approved') {
        if (this.roleOf(gid, target) !== undefined)
          return StoreResult.error('already exists');

        const settings = this.settings(gid);
        if (!this.canAssignRole(gid, actor, settings.memberRole))
          return StoreResult.error('permission denied');

        this.index
          .prepare('INSERT INTO members (gid, uid, role) VALUES (?, ?, ?)')
          .run(gid, target, settings.memberRole);
      }
      // 拒绝直接删除；通过后成员建立，申请也删除。
      this.index
        .prepare('DELETE FROM applications WHERE gid = ? AND uid = ?')
        .run(gid, target);
      return StoreResult.ok();
    });
  }

  private transferOwner(
    gid: string,
    actor: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const target = Bytes.to(data);
    if (target === '' || target === actor)
      return StoreResult.error('invalid argument');

    if (this.roleOf(gid, target) === undefined)
      return StoreResult.error('not found');

    const settings = this.settings(gid);
    if (
      settings.formerOwnerRole === OWNER ||
      settings.formerOwnerRole === settings.nonMemberRole ||
      settings.roles[settings.formerOwnerRole] === undefined
    )
      return StoreResult.error('invalid argument');

    return this.runTransaction(() => {
      this.index
        .prepare('UPDATE members SET role = ? WHERE gid = ? AND uid = ?')
        .run(OWNER, gid, target);
      this.index
        .prepare('UPDATE members SET role = ? WHERE gid = ? AND uid = ?')
        .run(settings.formerOwnerRole, gid, actor);
      this.index
        .prepare('UPDATE groups SET owner = ? WHERE gid = ?')
        .run(target, gid);
      return StoreResult.ok();
    });
  }

  // ----- routes

  private registerRoutes(): void {
    const router = this.router;

    // open

    router.addRoute('open', '', async (cred, storePath, options) => {
      if (options.write) return StoreResult.error('is a directory');
      if (!options.read) return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    });
    router.addRoute('open', 'create', async (cred, storePath, options) => {
      if (options.write || !options.read || cred.uid === '')
        return StoreResult.error('permission denied');

      return this.newHandle('f', storePath, options, cred);
    });
    router.addRoute('open', 'discover', async (cred, storePath, options) => {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');

      return this.newHandle('d', storePath, options, cred);
    });
    router.addRoute(
      'open',
      'gidof/<gxid>',
      async (cred, storePath, options, gxid) => {
        if (options.write || !options.read)
          return StoreResult.error('permission denied');

        if (this.gidOf(gxid) === undefined)
          return StoreResult.error('not found');

        return this.newHandle('f', storePath, options, cred);
      },
    );
    router.addRoute('open', '<gid>', async (cred, storePath, options, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      if (!this.can(gid, cred.uid, 'group.read'))
        return StoreResult.error('permission denied');

      if (options.write) return StoreResult.error('is a directory');
      if (!options.read) return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    });
    for (const [field, writePermission] of [
      ['name', 'group.editName'],
      ['gxid', 'group.editGxid'],
      ['owner', 'owner.transfer'],
    ] as const)
      router.addRoute(
        'open',
        `<gid>/${field}`,
        (cred, storePath, options, gid) =>
          this.openGroupField(
            cred,
            storePath,
            options,
            gid,
            'group.read',
            writePermission,
          ),
      );

    router.addRoute(
      'open',
      '<gid>/settings',
      async (cred, storePath, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write) return StoreResult.error('is a directory');
        if (!options.read) return StoreResult.error('permission denied');
        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/settings/visibility',
      async (cred, storePath, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.read && !this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (options.write && !this.can(gid, cred.uid, 'group.editSettings'))
          return StoreResult.error('permission denied');

        return this.newHandle('f', storePath, options, cred);
      },
    );
    for (const field of [
      'memberRole',
      'nonMemberRole',
      'formerOwnerRole',
    ] as const)
      router.addRoute(
        'open',
        `<gid>/settings/${field}`,
        (cred, storePath, options, gid) =>
          this.openGroupField(
            cred,
            storePath,
            options,
            gid,
            'group.readSettings',
            'roles.manage',
          ),
      );

    router.addRoute(
      'open',
      '<gid>/settings/roles',
      async (cred, storePath, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write) return StoreResult.error('is a directory');
        if (!options.read) return StoreResult.error('permission denied');
        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/settings/roles/<name>',
      async (cred, storePath, options, gid, name) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write) return StoreResult.error('is a directory');
        if (!options.read) return StoreResult.error('permission denied');
        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/settings/roles/<name>/rank',
      async (cred, storePath, options, gid, name) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.read && !this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (options.write && !this.can(gid, cred.uid, 'roles.manage'))
          return StoreResult.error('permission denied');

        if (options.read && this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return this.newHandle('f', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/settings/roles/<name>/permissions',
      async (cred, storePath, options, gid, name) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write) return StoreResult.error('is a directory');
        if (!options.read) return StoreResult.error('permission denied');
        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/settings/roles/<name>/permissions/<permission>',
      async (cred, storePath, options, gid, name) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.read && !this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (options.write && !this.can(gid, cred.uid, 'roles.manage'))
          return StoreResult.error('permission denied');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return this.newHandle('f', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/members',
      async (cred, storePath, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write || !options.read)
          return StoreResult.error('permission denied');

        if (!this.can(gid, cred.uid, 'members.read'))
          return StoreResult.error('permission denied');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/members/<uid>',
      async (cred, storePath, options, gid, uid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (!this.can(gid, cred.uid, 'members.read'))
          return StoreResult.error('permission denied');

        if (this.roleOf(gid, uid) === undefined)
          return StoreResult.error('not found');

        if (options.write) {
          if (uid === group.owner)
            return StoreResult.error('permission denied');

          if (!this.can(gid, cred.uid, 'members.write'))
            return StoreResult.error('permission denied');
        }
        return this.newHandle('f', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/messages',
      async (cred, storePath, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.read && !this.can(gid, cred.uid, 'messages.read'))
          return StoreResult.error('permission denied');

        if (options.write && !this.can(gid, cred.uid, 'messages.write'))
          return StoreResult.error('permission denied');

        if (!options.read && !options.write)
          return StoreResult.error('permission denied');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/messages/<mid>',
      async (cred, storePath, options, gid, mid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write || !options.read)
          return StoreResult.error('permission denied');

        if (!this.can(gid, cred.uid, 'messages.read'))
          return StoreResult.error('permission denied');

        if (this.message(gid, mid) === undefined)
          return StoreResult.error('not found');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    for (const field of ['body', 'sender', 'createdAt'] as const)
      router.addRoute(
        'open',
        `<gid>/messages/<mid>/${field}`,
        async (cred, storePath, options, gid, mid) => {
          const group = this.group(gid);
          if (group === undefined) return StoreResult.error('not found');
          if (options.write || !options.read)
            return StoreResult.error('permission denied');

          if (!this.can(gid, cred.uid, 'messages.read'))
            return StoreResult.error('permission denied');

          if (this.message(gid, mid) === undefined)
            return StoreResult.error('not found');

          return this.newHandle('f', storePath, options, cred);
        },
      );

    router.addRoute(
      'open',
      '<gid>/invites',
      async (cred, storePath, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (cred.uid === '') return StoreResult.error('permission denied');
        if (!this.can(gid, cred.uid, 'invites.manage'))
          return StoreResult.error('permission denied');

        if (!options.read && !options.write)
          return StoreResult.error('permission denied');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/invites/<code>',
      async (cred, storePath, options, gid, code) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write) {
          if (cred.uid === '') return StoreResult.error('permission denied');
          if (this.roleOf(gid, cred.uid) !== undefined)
            return StoreResult.error('already exists');
        }
        if (options.read)
          if (!this.can(gid, cred.uid, 'invites.manage'))
            return StoreResult.error('permission denied');

        if (!options.read && !options.write)
          return StoreResult.error('permission denied');

        if (this.invite(gid, code) === undefined)
          return StoreResult.error('not found');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    for (const field of ['createdBy', 'expiresAt'] as const)
      router.addRoute(
        'open',
        `<gid>/invites/<code>/${field}`,
        async (cred, storePath, options, gid, code) => {
          const group = this.group(gid);
          if (group === undefined) return StoreResult.error('not found');
          if (options.write || !options.read)
            return StoreResult.error('permission denied');

          if (!this.can(gid, cred.uid, 'invites.manage'))
            return StoreResult.error('permission denied');

          if (this.invite(gid, code) === undefined)
            return StoreResult.error('not found');

          return this.newHandle('f', storePath, options, cred);
        },
      );

    router.addRoute(
      'open',
      '<gid>/applications',
      async (cred, storePath, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (options.write || !options.read)
          return StoreResult.error('permission denied');

        if (!this.can(gid, cred.uid, 'applications.read'))
          return StoreResult.error('permission denied');

        return this.newHandle('d', storePath, options, cred);
      },
    );
    router.addRoute(
      'open',
      '<gid>/applications/<uid>',
      async (cred, storePath, options, gid, uid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        const target = uid as string;
        const self = target === cred.uid;
        if (options.read)
          if (!self && !this.can(gid, cred.uid, 'applications.read'))
            return StoreResult.error('permission denied');

        if (options.write)
          if (self) {
            if (target === '') return StoreResult.error('permission denied');

            if (!this.can(gid, cred.uid, 'applications.apply'))
              return StoreResult.error('permission denied');
          } else if (!this.can(gid, cred.uid, 'applications.manage'))
            return StoreResult.error('permission denied');

        if (!options.read && !options.write)
          return StoreResult.error('permission denied');

        if (
          options.read &&
          !options.write &&
          this.application(gid, target) === undefined
        )
          return StoreResult.error('not found');

        return this.newHandle('f', storePath, options, cred);
      },
    );

    // read

    router.addRoute('read', '', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute('read', 'discover', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute('read', 'create', async (fd, options) => {
      const handle = fdTable.get(fd);
      if (handle === undefined) return StoreResult.error('fd not exists');
      let gid = this.pendingCreates.get(fd);
      if (gid === undefined) {
        const created = this.createGroup(handle.credential.uid);
        if (!created.ok) return created;
        gid = created.value;
        this.pendingCreates.set(fd, gid);
      }
      return StoreResult.ok(Bytes.slice(Bytes.from(gid), options));
    });
    router.addRoute('read', 'gidof/<gxid>', async (_fd, options, gxid) => {
      const gid = this.gidOf(gxid);
      if (gid === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(gid), options));
    });
    router.addRoute('read', '<gid>', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute('read', '<gid>/name', async (_fd, options, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(group.name), options));
    });
    router.addRoute('read', '<gid>/gxid', async (_fd, options, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(group.gxid), options));
    });
    router.addRoute('read', '<gid>/owner', async (_fd, options, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(group.owner), options));
    });
    router.addRoute('read', '<gid>/settings', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute(
      'read',
      '<gid>/settings/visibility',
      async (_fd, options, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        return StoreResult.ok(
          Bytes.slice(Bytes.from(group.visibility), options),
        );
      },
    );
    for (const field of [
      'memberRole',
      'nonMemberRole',
      'formerOwnerRole',
    ] as const)
      router.addRoute(
        'read',
        `<gid>/settings/${field}`,
        async (_fd, options, gid) =>
          this.readSettingsField(gid, field, options),
      );

    router.addRoute('read', '<gid>/settings/roles', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute('read', '<gid>/settings/roles/<name>', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute(
      'read',
      '<gid>/settings/roles/<name>/rank',
      async (_fd, options, gid, name) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        const def = this.settings(gid).roles[name];
        if (def === undefined) return StoreResult.error('not found');
        return StoreResult.ok(
          Bytes.slice(Bytes.from(String(def.rank)), options),
        );
      },
    );
    router.addRoute(
      'read',
      '<gid>/settings/roles/<name>/permissions',
      async () => StoreResult.error('is a directory'),
    );
    router.addRoute(
      'read',
      '<gid>/settings/roles/<name>/permissions/<permission>',
      async (_fd, options, gid, name) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return StoreResult.ok(Bytes.slice(Bytes.empty, options));
      },
    );
    router.addRoute('read', '<gid>/members', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute(
      'read',
      '<gid>/members/<uid>',
      async (_fd, options, gid, uid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        const roleName = this.roleOf(gid, uid);
        if (roleName === undefined) return StoreResult.error('not found');
        return StoreResult.ok(Bytes.slice(Bytes.from(roleName), options));
      },
    );
    router.addRoute('read', '<gid>/messages', async (fd, _options, _gid) => {
      const pending = this.pendingMessages.get(fd);
      if (pending === undefined) return StoreResult.error('is a directory');
      return StoreResult.ok(Bytes.slice(Bytes.from(pending), _options));
    });
    router.addRoute('read', '<gid>/messages/<mid>', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute(
      'read',
      '<gid>/messages/<mid>/body',
      async (_fd, options, gid, mid) => {
        const row = this.message(gid, mid);
        if (row === undefined) return StoreResult.error('not found');
        return StoreResult.ok(Bytes.slice(this.bodyOf(row), options));
      },
    );
    for (const field of ['sender', 'createdAt'] as const)
      router.addRoute(
        'read',
        `<gid>/messages/<mid>/${field}`,
        async (_fd, options, gid, mid) =>
          this.readMessageField(gid, mid, field, options),
      );

    router.addRoute('read', '<gid>/invites', async (fd, options) => {
      const pending = this.pendingInvites.get(fd);
      if (pending === undefined) return StoreResult.error('is a directory');
      return StoreResult.ok(Bytes.slice(Bytes.from(pending), options));
    });
    router.addRoute('read', '<gid>/invites/<code>', async () =>
      StoreResult.error('is a directory'),
    );
    for (const field of ['createdBy', 'expiresAt'] as const)
      router.addRoute(
        'read',
        `<gid>/invites/<code>/${field}`,
        async (_fd, options, gid, code) =>
          this.readInviteField(gid, code, field, options),
      );

    router.addRoute('read', '<gid>/applications', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute(
      'read',
      '<gid>/applications/<uid>',
      async (_fd, options, gid, uid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        const row = this.application(gid, uid);
        if (row === undefined) return StoreResult.error('not found');
        return StoreResult.ok(
          Bytes.slice(Bytes.from(String(row['status'])), options),
        );
      },
    );

    // write

    router.addRoute('write', '', async () =>
      StoreResult.error('permission denied'),
    );
    router.addRoute('write', 'create', async () =>
      StoreResult.error('permission denied'),
    );
    router.addRoute('write', 'discover', async () =>
      StoreResult.error('permission denied'),
    );
    router.addRoute('write', 'gidof/<gxid>', async () =>
      StoreResult.error('permission denied'),
    );
    router.addRoute('write', '<gid>', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute('write', '<gid>/name', async (fd, data, options, gid) =>
      this.withHandle(fd, (handle) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'group.editName'))
          return StoreResult.error('permission denied');

        return this.updateText(gid, data, options);
      }),
    );
    router.addRoute('write', '<gid>/gxid', async (fd, data, _options, gid) =>
      this.withHandle(fd, (handle) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'group.editGxid'))
          return StoreResult.error('permission denied');

        return this.setGxid(gid, Bytes.to(data));
      }),
    );
    router.addRoute('write', '<gid>/owner', async (fd, data, _options, gid) =>
      this.withHandle(fd, (handle) =>
        this.transferOwner(gid, handle.credential.uid, data),
      ),
    );
    router.addRoute('write', '<gid>/settings', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute(
      'write',
      '<gid>/settings/visibility',
      async (_fd, data, _options, gid) => this.writeVisibility(gid, data),
    );
    router.addRoute(
      'write',
      '<gid>/settings/memberRole',
      async (fd, data, _options, gid) =>
        this.withHandle(fd, (handle) =>
          this.writeMemberRoleSetting(gid, handle.credential.uid, data),
        ),
    );
    router.addRoute(
      'write',
      '<gid>/settings/nonMemberRole',
      async (fd, data, _options, gid) =>
        this.withHandle(fd, (handle) =>
          this.writeNonMemberRole(gid, handle.credential.uid, data),
        ),
    );
    router.addRoute(
      'write',
      '<gid>/settings/formerOwnerRole',
      async (fd, data, _options, gid) =>
        this.withHandle(fd, (handle) =>
          this.writeFormerOwnerRole(gid, handle.credential.uid, data),
        ),
    );
    router.addRoute('write', '<gid>/settings/roles', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute('write', '<gid>/settings/roles/<name>', async () =>
      StoreResult.error('is a directory'),
    );
    router.addRoute(
      'write',
      '<gid>/settings/roles/<name>/rank',
      async (fd, data, _options, gid, name) =>
        this.withHandle(fd, (handle) =>
          this.writeRoleRank(gid, handle.credential.uid, name, data),
        ),
    );
    router.addRoute(
      'write',
      '<gid>/settings/roles/<name>/permissions',
      async () => StoreResult.error('is a directory'),
    );
    router.addRoute(
      'write',
      '<gid>/settings/roles/<name>/permissions/<permission>',
      async (fd, _data, _options, gid, name, permission) =>
        this.withHandle(fd, (handle) =>
          this.addRolePermission(gid, handle.credential.uid, name, permission),
        ),
    );
    router.addRoute(
      'rename',
      '<gid>/settings/roles/<name>',
      async (cred, _from, to, gid, name) => {
        const relative = to.relative.toString().replace(/^\/+/, '');
        const prefix = `${gid}/settings/roles/`;
        if (!relative.startsWith(prefix))
          return StoreResult.error('invalid argument');
        const nextName = relative.slice(prefix.length);
        if (nextName.includes('/'))
          return StoreResult.error('invalid argument');
        return this.renameRole(gid, cred.uid, name, nextName);
      },
    );
    router.addRoute('write', '<gid>/members', async () =>
      StoreResult.error('permission denied'),
    );
    router.addRoute(
      'write',
      '<gid>/members/<uid>',
      async (fd, data, _options, gid, uid) =>
        this.withHandle(fd, (handle) =>
          this.writeMember(gid, handle.credential.uid, uid, data),
        ),
    );
    router.addRoute(
      'write',
      '<gid>/messages',
      async (fd, data, _options, gid) =>
        this.withHandle(fd, (handle) => {
          if (this.group(gid) === undefined)
            return StoreResult.error('not found');

          if (!this.can(gid, handle.credential.uid, 'messages.write'))
            return StoreResult.error('permission denied');

          const created = this.createMessage(gid, handle.credential.uid, data);
          if (!created.ok) return created;
          this.pendingMessages.set(fd, created.value);
          return StoreResult.ok();
        }),
    );
    router.addRoute('write', '<gid>/messages/<mid>', async () =>
      StoreResult.error('is a directory'),
    );
    for (const field of ['body', 'sender', 'createdAt'] as const)
      router.addRoute('write', `<gid>/messages/<mid>/${field}`, async () =>
        StoreResult.error('permission denied'),
      );

    router.addRoute(
      'write',
      '<gid>/invites',
      async (fd, _data, _options, gid) =>
        this.withHandle(fd, (handle) => {
          if (this.group(gid) === undefined)
            return StoreResult.error('not found');

          if (!this.can(gid, handle.credential.uid, 'invites.manage'))
            return StoreResult.error('permission denied');

          const created = this.createInvite(gid, handle.credential.uid);
          if (!created.ok) return created;
          this.pendingInvites.set(fd, created.value);
          return StoreResult.ok();
        }),
    );
    router.addRoute(
      'write',
      '<gid>/invites/<code>',
      async (fd, _data, _options, gid, code) =>
        this.withHandle(fd, (handle) =>
          this.redeemInvite(gid, handle.credential.uid, code),
        ),
    );
    for (const field of ['createdBy', 'expiresAt'] as const)
      router.addRoute('write', `<gid>/invites/<code>/${field}`, async () =>
        StoreResult.error('permission denied'),
      );

    router.addRoute('write', '<gid>/applications', async () =>
      StoreResult.error('permission denied'),
    );
    router.addRoute(
      'write',
      '<gid>/applications/<uid>',
      async (fd, data, _options, gid, uid) =>
        this.withHandle(fd, (handle) =>
          this.writeApplication(gid, handle.credential.uid, uid, data),
        ),
    );

    // readdir

    router.addRoute('readdir', '', async (fd, options) =>
      this.withHandle(fd, (handle) => {
        const rows = this.index
          .prepare('SELECT gid FROM members WHERE uid = ? ORDER BY gid')
          .all(handle.credential.uid) as Record<string, unknown>[];
        return StoreResult.ok(
          readdirPage(
            rows.map((row) => String(row['gid'])),
            options,
          ),
        );
      }),
    );
    router.addRoute('readdir', 'discover', async (_fd, options) => {
      const rows = this.index
        .prepare(
          "SELECT gid FROM groups WHERE visibility = 'public' ORDER BY gid",
        )
        .all() as Record<string, unknown>[];
      return StoreResult.ok(
        readdirPage(
          rows.map((row) => String(row['gid'])),
          options,
        ),
      );
    });
    router.addRoute('readdir', 'create', async () =>
      StoreResult.error('not a directory'),
    );
    router.addRoute('readdir', 'gidof/<gxid>', async () =>
      StoreResult.error('not a directory'),
    );
    router.addRoute('readdir', '<gid>', async (fd, options, gid) => {
      const handle = fdTable.get(fd);
      if (handle === undefined) return StoreResult.error('fd not exists');
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, handle.credential.uid, 'group.read'))
        return StoreResult.error('permission denied');

      return StoreResult.ok(
        readdirPage(
          [
            'name',
            'gxid',
            'owner',
            'settings',
            'members',
            'messages',
            'invites',
            'applications',
          ],
          options,
        ),
      );
    });
    router.addRoute('readdir', '<gid>/settings', async (fd, options, gid) => {
      const handle = fdTable.get(fd);
      if (handle === undefined) return StoreResult.error('fd not exists');
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, handle.credential.uid, 'group.readSettings'))
        return StoreResult.error('permission denied');

      return StoreResult.ok(
        readdirPage(
          [
            'visibility',
            'memberRole',
            'nonMemberRole',
            'formerOwnerRole',
            'roles',
          ],
          options,
        ),
      );
    });
    router.addRoute(
      'readdir',
      '<gid>/settings/roles',
      async (fd, options, gid) => {
        const handle = fdTable.get(fd);
        if (handle === undefined) return StoreResult.error('fd not exists');
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        return StoreResult.ok(
          readdirPage(Object.keys(this.settings(gid).roles).sort(), options),
        );
      },
    );
    router.addRoute(
      'readdir',
      '<gid>/settings/roles/<name>',
      async (fd, options, gid, name) => {
        const handle = fdTable.get(fd);
        if (handle === undefined) return StoreResult.error('fd not exists');
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return StoreResult.ok(readdirPage(['rank', 'permissions'], options));
      },
    );
    router.addRoute(
      'readdir',
      '<gid>/settings/roles/<name>/permissions',
      async (fd, options, gid, name) => {
        const handle = fdTable.get(fd);
        if (handle === undefined) return StoreResult.error('fd not exists');
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        const def = this.settings(gid).roles[name];
        if (def === undefined) return StoreResult.error('not found');
        return StoreResult.ok(
          readdirPage([...def.permissions].sort(), options),
        );
      },
    );
    router.addRoute('readdir', '<gid>/members', async (fd, options, gid) => {
      const handle = fdTable.get(fd);
      if (handle === undefined) return StoreResult.error('fd not exists');
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, handle.credential.uid, 'members.read'))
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
    });
    router.addRoute('readdir', '<gid>/messages', async (fd, options, gid) => {
      const handle = fdTable.get(fd);
      if (handle === undefined) return StoreResult.error('fd not exists');
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, handle.credential.uid, 'messages.read'))
        return StoreResult.error('permission denied');

      const db = this.openMessageDb(gid, false);
      if (db === undefined) return StoreResult.ok([]);
      try {
        const rows = db
          .prepare('SELECT mid FROM messages ORDER BY mid')
          .all() as Record<string, unknown>[];
        return StoreResult.ok(
          readdirPage(
            rows.map((row) => String(row['mid'])),
            options,
          ),
        );
      } finally {
        db.close();
      }
    });
    router.addRoute(
      'readdir',
      '<gid>/messages/<mid>',
      async (fd, options, gid, mid) => {
        const handle = fdTable.get(fd);
        if (handle === undefined) return StoreResult.error('fd not exists');
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'messages.read'))
          return StoreResult.error('permission denied');

        if (this.message(gid, mid) === undefined)
          return StoreResult.error('not found');

        return StoreResult.ok(
          readdirPage(['body', 'sender', 'createdAt'], options),
        );
      },
    );
    router.addRoute('readdir', '<gid>/invites', async (fd, options, gid) => {
      const handle = fdTable.get(fd);
      if (handle === undefined) return StoreResult.error('fd not exists');
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, handle.credential.uid, 'invites.manage'))
        return StoreResult.error('permission denied');

      this.pruneInvites(gid);
      const rows = this.index
        .prepare('SELECT code FROM invites WHERE gid = ? ORDER BY code')
        .all(gid) as Record<string, unknown>[];
      return StoreResult.ok(
        readdirPage(
          rows.map((row) => String(row['code'])),
          options,
        ),
      );
    });
    router.addRoute(
      'readdir',
      '<gid>/invites/<code>',
      async (fd, options, gid, code) => {
        const handle = fdTable.get(fd);
        if (handle === undefined) return StoreResult.error('fd not exists');
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'invites.manage'))
          return StoreResult.error('permission denied');

        if (this.invite(gid, code) === undefined)
          return StoreResult.error('not found');

        return StoreResult.ok(readdirPage(['createdBy', 'expiresAt'], options));
      },
    );
    router.addRoute(
      'readdir',
      '<gid>/applications',
      async (fd, options, gid) => {
        const handle = fdTable.get(fd);
        if (handle === undefined) return StoreResult.error('fd not exists');
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, handle.credential.uid, 'applications.read'))
          return StoreResult.error('permission denied');

        const rows = this.index
          .prepare('SELECT uid FROM applications WHERE gid = ? ORDER BY uid')
          .all(gid) as Record<string, unknown>[];
        return StoreResult.ok(
          readdirPage(
            rows.map((row) => String(row['uid'])),
            options,
          ),
        );
      },
    );

    // getattr

    router.addRoute('getattr', '', async () => this.stat('d'));
    router.addRoute('getattr', 'create', async () => this.stat('f'));
    router.addRoute('getattr', 'discover', async () => this.stat('d'));
    router.addRoute('getattr', 'gidof/<gxid>', async (_cred, _path, gxid) => {
      const gid = this.gidOf(gxid);
      if (gid === undefined) return StoreResult.error('not found');
      return this.statText(gid);
    });
    router.addRoute('getattr', '<gid>', async (cred, _path, gid) => {
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, cred.uid, 'group.read'))
        return StoreResult.error('permission denied');

      return this.stat('d');
    });
    router.addRoute('getattr', '<gid>/name', async (cred, _path, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      if (!this.can(gid, cred.uid, 'group.read'))
        return StoreResult.error('permission denied');

      return this.statText(group.name);
    });
    router.addRoute('getattr', '<gid>/gxid', async (cred, _path, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      if (!this.can(gid, cred.uid, 'group.read'))
        return StoreResult.error('permission denied');

      return this.statText(group.gxid);
    });
    router.addRoute('getattr', '<gid>/owner', async (cred, _path, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      if (!this.can(gid, cred.uid, 'group.read'))
        return StoreResult.error('permission denied');

      return this.statText(group.owner);
    });
    router.addRoute('getattr', '<gid>/settings', async (cred, _path, gid) => {
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, cred.uid, 'group.readSettings'))
        return StoreResult.error('permission denied');

      return this.stat('d');
    });
    router.addRoute(
      'getattr',
      '<gid>/settings/visibility',
      async (cred, _path, gid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        return this.statText(group.visibility);
      },
    );
    for (const field of [
      'memberRole',
      'nonMemberRole',
      'formerOwnerRole',
    ] as const)
      router.addRoute(
        'getattr',
        `<gid>/settings/${field}`,
        async (cred, _path, gid) => {
          if (this.group(gid) === undefined)
            return StoreResult.error('not found');

          if (!this.can(gid, cred.uid, 'group.readSettings'))
            return StoreResult.error('permission denied');

          return this.statText(this.settings(gid)[field]);
        },
      );

    router.addRoute(
      'getattr',
      '<gid>/settings/roles',
      async (cred, _path, gid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        return this.stat('d');
      },
    );
    router.addRoute(
      'getattr',
      '<gid>/settings/roles/<name>',
      async (cred, _path, gid, name) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return this.stat('d');
      },
    );
    router.addRoute(
      'getattr',
      '<gid>/settings/roles/<name>/rank',
      async (cred, _path, gid, name) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        const def = this.settings(gid).roles[name];
        if (def === undefined) return StoreResult.error('not found');
        return this.statText(String(def.rank));
      },
    );
    router.addRoute(
      'getattr',
      '<gid>/settings/roles/<name>/permissions',
      async (cred, _path, gid, name) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return this.stat('d');
      },
    );
    router.addRoute(
      'getattr',
      '<gid>/settings/roles/<name>/permissions/<permission>',
      async (cred, _path, gid, name) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'group.readSettings'))
          return StoreResult.error('permission denied');

        if (this.settings(gid).roles[name] === undefined)
          return StoreResult.error('not found');

        return this.stat('f');
      },
    );
    router.addRoute('getattr', '<gid>/members', async (cred, _path, gid) => {
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, cred.uid, 'members.read'))
        return StoreResult.error('permission denied');

      return this.stat('d');
    });
    router.addRoute(
      'getattr',
      '<gid>/members/<uid>',
      async (cred, _path, gid, uid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'members.read'))
          return StoreResult.error('permission denied');

        const roleName = this.roleOf(gid, uid);
        if (roleName === undefined) return StoreResult.error('not found');
        return this.statText(roleName);
      },
    );
    router.addRoute('getattr', '<gid>/messages', async (cred, _path, gid) => {
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, cred.uid, 'messages.read'))
        return StoreResult.error('permission denied');

      return this.stat('d');
    });
    router.addRoute(
      'getattr',
      '<gid>/messages/<mid>',
      async (cred, _path, gid, mid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'messages.read'))
          return StoreResult.error('permission denied');

        if (this.message(gid, mid) === undefined)
          return StoreResult.error('not found');

        return this.stat('d');
      },
    );
    router.addRoute(
      'getattr',
      '<gid>/messages/<mid>/body',
      async (cred, _path, gid, mid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'messages.read'))
          return StoreResult.error('permission denied');

        const row = this.message(gid, mid);
        if (row === undefined) return StoreResult.error('not found');
        return this.stat('f', this.bodyOf(row).length);
      },
    );
    for (const field of ['sender', 'createdAt'] as const)
      router.addRoute(
        'getattr',
        `<gid>/messages/<mid>/${field}`,
        async (cred, _path, gid, mid) =>
          this.statMessageField(cred, gid, mid, field),
      );

    router.addRoute('getattr', '<gid>/invites', async (cred, _path, gid) => {
      if (this.group(gid) === undefined) return StoreResult.error('not found');

      if (!this.can(gid, cred.uid, 'invites.manage'))
        return StoreResult.error('permission denied');

      return this.stat('d');
    });
    router.addRoute(
      'getattr',
      '<gid>/invites/<code>',
      async (cred, _path, gid, code) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'invites.manage'))
          return StoreResult.error('permission denied');

        if (this.invite(gid, code) === undefined)
          return StoreResult.error('not found');

        return this.stat('d');
      },
    );
    for (const field of ['createdBy', 'expiresAt'] as const)
      router.addRoute(
        'getattr',
        `<gid>/invites/<code>/${field}`,
        async (cred, _path, gid, code) =>
          this.statInviteField(cred, gid, code, field),
      );

    router.addRoute(
      'getattr',
      '<gid>/applications',
      async (cred, _path, gid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'applications.read'))
          return StoreResult.error('permission denied');

        return this.stat('d');
      },
    );
    router.addRoute(
      'getattr',
      '<gid>/applications/<uid>',
      async (cred, _path, gid, uid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (uid !== cred.uid && !this.can(gid, cred.uid, 'applications.read'))
          return StoreResult.error('permission denied');

        const row = this.application(gid, uid);
        if (row === undefined) return StoreResult.error('not found');
        return this.statText(String(row['status']));
      },
    );

    // unlink

    router.addRoute(
      'unlink',
      '<gid>/members/<uid>',
      async (cred, _path, gid, uid) => {
        const group = this.group(gid);
        if (group === undefined) return StoreResult.error('not found');
        if (uid === group.owner) return StoreResult.error('permission denied');
        if (this.roleOf(gid, uid) === undefined)
          return StoreResult.error('not found');

        if (uid === cred.uid) {
          if (!this.can(gid, cred.uid, 'members.leave'))
            return StoreResult.error('permission denied');
        } else if (!this.canManageMember(gid, cred.uid, uid))
          return StoreResult.error('permission denied');

        return this.removeMember(gid, uid);
      },
    );
    router.addRoute(
      'unlink',
      '<gid>/invites/<code>',
      async (cred, _path, gid, code) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (!this.can(gid, cred.uid, 'invites.manage'))
          return StoreResult.error('permission denied');

        return this.revokeInvite(gid, code);
      },
    );
    router.addRoute(
      'unlink',
      '<gid>/applications/<uid>',
      async (cred, _path, gid, uid) => {
        if (this.group(gid) === undefined)
          return StoreResult.error('not found');

        if (uid !== cred.uid && !this.can(gid, cred.uid, 'applications.manage'))
          return StoreResult.error('permission denied');

        if (this.application(gid, uid) === undefined)
          return StoreResult.error('not found');

        return this.removeApplication(gid, uid);
      },
    );
    router.addRoute(
      'unlink',
      '<gid>/settings/roles/<name>/permissions/<permission>',
      async (cred, _path, gid, name, permission) => {
        return this.removeRolePermission(gid, cred.uid, name, permission);
      },
    );

    // rmdir

    router.addRoute('rmdir', '<gid>', async (cred, _path, gid) => {
      const group = this.group(gid);
      if (group === undefined) return StoreResult.error('not found');
      if (!this.can(gid, cred.uid, 'group.dissolve'))
        return StoreResult.error('permission denied');

      return this.dissolveGroup(gid);
    });
    router.addRoute(
      'rmdir',
      '<gid>/settings/roles/<name>',
      async (cred, _path, gid, name) => this.deleteRole(gid, cred.uid, name),
    );
    for (const on of [
      '<gid>/settings',
      '<gid>/settings/roles',
      '<gid>/settings/roles/<name>/permissions',
      '<gid>/members',
      '<gid>/messages',
      '<gid>/messages/<mid>',
      '<gid>/invites',
      '<gid>/invites/<code>',
      '<gid>/applications',
    ])
      router.addRoute('rmdir', on, async () =>
        StoreResult.error('permission denied'),
      );
  }

  // ----- Store interface

  async open(
    cred: Credential,
    storePath: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    return this.router.invoke('open', storePath.relative, [
      cred,
      storePath,
      options,
    ]) as Promise<StoreResult<StoreFd>>;
  }

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = fdTable.get(fd);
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
    const handle = fdTable.get(fd);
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
    const handle = fdTable.get(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.options.read) return StoreResult.error('permission denied');
    return this.router.invoke('readdir', handle.path.relative, [
      fd,
      options,
    ]) as Promise<StoreResult<string[]>>;
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    this.pendingCreates.delete(fd);
    this.pendingInvites.delete(fd);
    this.pendingMessages.delete(fd);
    return fdTable.remove(fd);
  }

  async watch(
    cred: Credential,
    storePath: StorePath,
    _options: WatchOptions,
  ): Promise<StoreResult<StoreFd>> {
    const relative = storePath.relative.toString().replace(/^\/+/, '');
    const gid = relative.split('/').filter(Boolean)[0];
    if (gid === undefined || this.group(gid) === undefined)
      return StoreResult.error('not found');
    if (
      relative !== `${gid}/messages` &&
      !relative.startsWith(`${gid}/messages/`)
    )
      return StoreResult.error('invalid argument');
    if (!this.can(gid, cred.uid, 'messages.read'))
      return StoreResult.error('permission denied');

    const handle = StoreHandle.create(
      fdTable,
      'f',
      storePath,
      StoreOptions.read,
      cred,
    );
    return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
  }

  async getattr(
    cred: Credential,
    storePath: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    return this.router.invoke('getattr', storePath.relative, [
      cred,
      storePath,
    ]) as Promise<StoreResult<StoreStat>>;
  }

  async unlink(
    cred: Credential,
    storePath: StorePath,
  ): Promise<StoreResult<void>> {
    return this.router.invoke('unlink', storePath.relative, [
      cred,
      storePath,
    ]) as Promise<StoreResult<void>>;
  }

  async rmdir(
    cred: Credential,
    storePath: StorePath,
  ): Promise<StoreResult<void>> {
    return this.router.invoke('rmdir', storePath.relative, [
      cred,
      storePath,
    ]) as Promise<StoreResult<void>>;
  }

  async rename(
    cred: Credential,
    from: StorePath,
    to: StorePath,
  ): Promise<StoreResult<void>> {
    return this.router.invoke('rename', from.relative, [
      cred,
      from,
      to,
    ]) as Promise<StoreResult<void>>;
  }

  async mkdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }
}
