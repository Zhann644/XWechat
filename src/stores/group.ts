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
 * - index.db 管 groups / members / settings / invites / applications / gid_index；
 * - 每群消息库懒创建；
 * - 角色权限表存在 settings 里，owner 行锁定；
 * - 未加入者使用 nonMemberRole；
 * - members 不能直接创建，只能邀请兑换或申请通过；
 * - write 没有业务返回值，code/mid 通过同一 fd read。
 */

type Permission =
  | 'group.read'
  | 'group.editName'
  | 'group.editGxid'
  | 'group.readSettings'
  | 'group.editSettings'
  | 'group.dissolve'
  | 'members.read'
  | 'members.manage'
  | 'members.write'
  | 'members.leave'
  | 'messages.read'
  | 'messages.write'
  | 'invites.manage'
  | 'applications.apply'
  | 'applications.read'
  | 'applications.manage'
  | 'owner.transfer'
  | 'roles.manage';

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

type SettingsView = GroupSettings & {
  visibility: Visibility;
};

const nextId = monotonicFactory();
const GXID_MIN = 11;
const INVITE_TTL = 24 * 60 * 60 * 1000;
const OWNER = 'owner';
const VISITOR = 'visitor';
const MEMBER = 'member';
const ADMIN = 'admin';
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

const ALL_PERMISSIONS: readonly Permission[] = [
  'group.read',
  'group.editName',
  'group.editGxid',
  'group.readSettings',
  'group.editSettings',
  'group.dissolve',
  'members.read',
  'members.manage',
  'members.write',
  'members.leave',
  'messages.read',
  'messages.write',
  'invites.manage',
  'applications.apply',
  'applications.read',
  'applications.manage',
  'owner.transfer',
  'roles.manage',
];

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
  body TEXT NOT NULL
);
`;

function role(rank: number, permissions: readonly Permission[]): Role {
  return { rank, permissions: [...permissions] };
}

function presetRoles(): Record<string, Role> {
  return {
    owner: role(1000, ALL_PERMISSIONS),
    admin: role(100, [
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
    member: role(10, [
      'group.read',
      'group.readSettings',
      'members.read',
      'members.leave',
      'messages.read',
      'messages.write',
    ]),
    visitor: role(0, ['group.read', 'members.read']),
  };
}

function defaultSettings(): GroupSettings {
  return {
    roles: presetRoles(),
    memberRole: MEMBER,
    nonMemberRole: VISITOR,
    formerOwnerRole: ADMIN,
  };
}

function isVisibility(value: unknown): value is Visibility {
  return value === 'private' || value === 'public';
}

function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && PERMISSIONS.has(value);
}

function parseRole(value: unknown): Role | undefined {
  if (value === undefined || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const rank = record['rank'];
  const permissions = record['permissions'];
  if (typeof rank !== 'number' || !Number.isInteger(rank)) return undefined;
  if (rank < 0 || rank > 1000) return undefined;
  if (!Array.isArray(permissions)) return undefined;
  if (!permissions.every(isPermission)) return undefined;
  return {
    rank,
    permissions: [...new Set(permissions)],
  };
}

function validRoleName(name: string): boolean {
  if (name === '' || name === OWNER) return false;
  const parsed = Path.of(name);
  return parsed !== undefined && parsed.length === 1;
}

function cloneSettings(settings: GroupSettings): GroupSettings {
  return {
    roles: Object.fromEntries(
      Object.entries(settings.roles).map(([name, value]) => [
        name,
        { rank: value.rank, permissions: [...value.permissions] },
      ]),
    ),
    memberRole: settings.memberRole,
    nonMemberRole: settings.nonMemberRole,
    formerOwnerRole: settings.formerOwnerRole,
  };
}

function normalizeSettings(value: unknown): GroupSettings {
  const defaults = defaultSettings();
  if (value === undefined || typeof value !== 'object') return defaults;
  const record = value as Record<string, unknown>;
  const rawRoles = record['roles'];
  const roles =
    rawRoles !== undefined && typeof rawRoles === 'object'
      ? { ...defaults.roles }
      : defaults.roles;

  if (rawRoles !== undefined && typeof rawRoles === 'object') {
    for (const [name, rawRole] of Object.entries(
      rawRoles as Record<string, unknown>,
    )) {
      const parsed = parseRole(rawRole);
      if (parsed !== undefined && validRoleName(name)) roles[name] = parsed;
    }
  }

  // owner 行永远来自预设；预设名字不允许被删除。
  roles[OWNER] = role(1000, ALL_PERMISSIONS);
  for (const name of [ADMIN, MEMBER, VISITOR]) {
    const preset = defaults.roles[name];
    if (preset !== undefined && roles[name] === undefined) roles[name] = preset;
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
    this.migrate();
  }

  dispose(): void {
    try {
      this.index.close();
    } catch {
      /* ignore */
    }
  }

  private migrate(): void {
    try {
      this.index.exec(
        "UPDATE groups SET visibility = 'public' WHERE visibility = 'meta'",
      );
    } catch {
      /* ignore */
    }

    try {
      const columns = this.index
        .prepare("PRAGMA table_info('invites')")
        .all() as Record<string, unknown>[];
      if (columns.some((column) => String(column['name']) === 'role')) {
        try {
          this.index.exec('ALTER TABLE invites DROP COLUMN role');
        } catch {
          // 老 SQLite 不支持 DROP COLUMN：重建表，丢掉 role 列。
          try {
            this.index.exec('BEGIN IMMEDIATE');
            this.index.exec('ALTER TABLE invites RENAME TO invites_old');
            this.index.exec(`
              CREATE TABLE invites (
                gid TEXT NOT NULL,
                code TEXT PRIMARY KEY,
                created_by TEXT NOT NULL,
                expires_at INTEGER NOT NULL DEFAULT 0
              )
            `);
            this.index.exec(`
              INSERT INTO invites (gid, code, created_by, expires_at)
              SELECT gid, code, created_by, 0 FROM invites_old
            `);
            this.index.exec('DROP TABLE invites_old');
            this.index.exec('COMMIT');
          } catch {
            try {
              this.index.exec('ROLLBACK');
            } catch {
              /* ignore */
            }
          }
        }
      }
    } catch {
      /* ignore */
    }

    try {
      const columns = this.index
        .prepare("PRAGMA table_info('invites')")
        .all() as Record<string, unknown>[];
      if (!columns.some((column) => String(column['name']) === 'expires_at')) {
        this.index.exec(
          'ALTER TABLE invites ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0',
        );
      }
      this.index
        .prepare('UPDATE invites SET expires_at = ? WHERE expires_at = 0')
        .run(Date.now() + INVITE_TTL);
    } catch {
      /* ignore */
    }
  }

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
    if (row === undefined) return defaultSettings();
    const parsed = Bytes2JSON<Record<string, unknown>>(
      Bytes.from(String(row['data'] ?? '')),
    );
    return normalizeSettings(parsed);
  }

  private settingsView(group: GroupRow): SettingsView {
    return { ...this.settings(group.gid), visibility: group.visibility };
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
    if (!this.can(gid, actor, 'members.write')) return false;
    if (!this.canAssignRole(gid, actor, nextRole)) return false;
    const settings = this.settings(gid);
    return (settings.roles[targetRole]?.rank ?? 0) < this.actorRank(gid, actor);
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
          .run(gid, JSON.stringify(defaultSettings()));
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

  // ----- open

  async open(
    cred: Credential,
    storePath: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const relative = storePath.relative;
    const key = relative.key();

    if (key === 'create') {
      if (options.write || !options.read || cred.uid === '')
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    }

    if (key === 'discover') {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    }

    if (key.startsWith('gidof/')) {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      if (relative.length !== 2) return StoreResult.error('not found');
      const gxid = relative.rest(1).key();
      if (this.gidOf(gxid) === undefined) return StoreResult.error('not found');
      return this.newHandle('f', storePath, options, cred);
    }

    if (key === '') {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    }

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') {
      if (!this.can(gid, cred.uid, 'group.read'))
        return StoreResult.error('permission denied');
      if (options.write) return StoreResult.error('is a directory');
      if (!options.read) return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    }

    if (field === 'name' || field === 'gxid' || field === 'owner') {
      if (options.write) {
        const permission =
          field === 'name'
            ? 'group.editName'
            : field === 'gxid'
              ? 'group.editGxid'
              : 'owner.transfer';
        if (!this.can(gid, cred.uid, permission))
          return StoreResult.error('permission denied');
      } else if (!this.can(gid, cred.uid, 'group.read')) {
        return StoreResult.error('permission denied');
      }
      return this.newHandle('f', storePath, options, cred);
    }

    if (field === 'settings') {
      if (options.read && !this.can(gid, cred.uid, 'group.readSettings'))
        return StoreResult.error('permission denied');
      if (
        options.write &&
        !this.can(gid, cred.uid, 'group.editSettings') &&
        !this.can(gid, cred.uid, 'roles.manage')
      )
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    }

    if (field === 'members') {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      if (!this.can(gid, cred.uid, 'members.read'))
        return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    }

    if (field.startsWith('members/')) {
      if (rest.rest(1).at(0) === undefined || rest.rest(1).length !== 1)
        return StoreResult.error('not found');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      if (!this.can(gid, cred.uid, 'members.read'))
        return StoreResult.error('permission denied');
      if (this.roleOf(gid, target) === undefined)
        return StoreResult.error('not found');
      if (options.write && target === group.owner)
        return StoreResult.error('permission denied');
      if (options.write && !this.can(gid, cred.uid, 'members.write'))
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    }

    if (field === 'messages') {
      if (options.read && !this.can(gid, cred.uid, 'messages.read'))
        return StoreResult.error('permission denied');
      if (options.write && !this.can(gid, cred.uid, 'messages.write'))
        return StoreResult.error('permission denied');
      if (!options.read && !options.write)
        return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    }

    if (field.startsWith('messages/')) {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      if (!this.can(gid, cred.uid, 'messages.read'))
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
    }

    if (field === 'invites') {
      if (cred.uid === '') return StoreResult.error('permission denied');
      if (!this.can(gid, cred.uid, 'invites.manage'))
        return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    }

    if (field.startsWith('invites/')) {
      if (rest.rest(1).at(0) === undefined || rest.rest(1).length !== 1)
        return StoreResult.error('not found');
      const code = rest.rest(1).at(0);
      if (code === undefined) return StoreResult.error('not found');
      if (options.read && !this.can(gid, cred.uid, 'invites.manage'))
        return StoreResult.error('permission denied');
      if (options.write) {
        if (cred.uid === '') return StoreResult.error('permission denied');
        if (this.roleOf(gid, cred.uid) !== undefined)
          return StoreResult.error('already exists');
        if (this.invite(gid, code) === undefined)
          return StoreResult.error('not found');
      }
      return this.newHandle('f', storePath, options, cred);
    }

    if (field === 'applications') {
      if (options.write || !options.read)
        return StoreResult.error('permission denied');
      if (!this.can(gid, cred.uid, 'applications.read'))
        return StoreResult.error('permission denied');
      return this.newHandle('d', storePath, options, cred);
    }

    if (field.startsWith('applications/')) {
      if (rest.rest(1).length !== 1) return StoreResult.error('not found');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      const self = target === cred.uid;
      if (
        options.read &&
        !self &&
        !this.can(gid, cred.uid, 'applications.read')
      )
        return StoreResult.error('permission denied');
      if (
        options.write &&
        !self &&
        !this.can(gid, cred.uid, 'applications.manage')
      )
        return StoreResult.error('permission denied');
      if (options.write && self && cred.uid === '')
        return StoreResult.error('permission denied');
      if (
        options.write &&
        self &&
        !this.can(gid, cred.uid, 'applications.apply')
      )
        return StoreResult.error('permission denied');
      return this.newHandle('f', storePath, options, cred);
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
    const credential = handle.credential;

    if (key === 'create') {
      let gid = this.pendingCreates.get(fd);
      if (gid === undefined) {
        const created = this.createGroup(credential.uid);
        if (!created.ok) return created;
        gid = created.value;
        this.pendingCreates.set(fd, gid);
      }
      return StoreResult.ok(Bytes.slice(JSON2Bytes({ gid }), options));
    }

    if (key.startsWith('gidof/')) {
      if (relative.length !== 2) return StoreResult.error('not found');
      const gid = this.gidOf(relative.rest(1).key());
      if (gid === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(gid), options));
    }

    if (key === 'discover') return StoreResult.error('is a directory');
    if (key === '') return StoreResult.error('is a directory');

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') return StoreResult.error('is a directory');
    if (field === 'name')
      return StoreResult.ok(Bytes.slice(Bytes.from(group.name), options));
    if (field === 'gxid')
      return StoreResult.ok(Bytes.slice(Bytes.from(group.gxid), options));
    if (field === 'owner')
      return StoreResult.ok(Bytes.slice(Bytes.from(group.owner), options));
    if (field === 'settings')
      return StoreResult.ok(
        Bytes.slice(JSON2Bytes(this.settingsView(group)), options),
      );

    if (field === 'members') return StoreResult.error('is a directory');
    if (field.startsWith('members/')) {
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      const targetRole = this.roleOf(gid, target);
      if (targetRole === undefined) return StoreResult.error('not found');
      return StoreResult.ok(Bytes.slice(Bytes.from(targetRole), options));
    }

    if (field === 'messages') {
      const pending = this.pendingMessages.get(fd);
      if (pending !== undefined)
        return StoreResult.ok(
          Bytes.slice(JSON2Bytes({ mid: pending }), options),
        );
      return StoreResult.error('is a directory');
    }

    if (field.startsWith('messages/')) {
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
      const pending = this.pendingInvites.get(fd);
      if (pending !== undefined)
        return StoreResult.ok(
          Bytes.slice(JSON2Bytes({ code: pending }), options),
        );
      return StoreResult.error('is a directory');
    }

    if (field.startsWith('invites/')) {
      const code = rest.rest(1).at(0);
      if (code === undefined) return StoreResult.error('not found');
      const row = this.invite(gid, code);
      if (row === undefined) return StoreResult.error('not found');
      return StoreResult.ok(
        Bytes.slice(
          JSON2Bytes({
            code,
            createdBy: String(row['created_by']),
            expiresAt: Number(row['expires_at']),
          }),
          options,
        ),
      );
    }

    if (field === 'applications') return StoreResult.error('is a directory');
    if (field.startsWith('applications/')) {
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      const row = this.application(gid, target);
      if (row === undefined) return StoreResult.error('not found');
      return StoreResult.ok(
        Bytes.slice(Bytes.from(String(row['status'])), options),
      );
    }

    return StoreResult.error('not found');
  }

  // ----- write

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
    const credential = handle.credential;

    if (key === 'create' || key === 'discover' || key === '')
      return StoreResult.error('permission denied');

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === 'name') {
      if (!this.can(gid, credential.uid, 'group.editName'))
        return StoreResult.error('permission denied');
      return this.updateText(gid, data, options);
    }

    if (field === 'gxid') {
      if (!this.can(gid, credential.uid, 'group.editGxid'))
        return StoreResult.error('permission denied');
      return this.setGxid(gid, Bytes.to(data));
    }

    if (field === 'settings') {
      return this.writeSettings(gid, credential.uid, data);
    }

    if (field === 'owner') {
      return this.transferOwner(gid, credential.uid, data);
    }

    if (field.startsWith('members/')) {
      return this.writeMember(gid, credential.uid, rest.rest(1), data);
    }

    if (field === 'messages') {
      if (!this.can(gid, credential.uid, 'messages.write'))
        return StoreResult.error('permission denied');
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
        ).run(mid, credential.uid, body);
        this.pendingMessages.set(fd, mid);
        return StoreResult.ok();
      } catch {
        return StoreResult.error('invalid argument');
      } finally {
        db.close();
      }
    }

    if (field === 'invites') {
      if (!this.can(gid, credential.uid, 'invites.manage'))
        return StoreResult.error('permission denied');
      const code = nextId();
      return this.runTransaction(() => {
        try {
          this.index
            .prepare(
              'INSERT INTO invites (gid, code, created_by, expires_at) VALUES (?, ?, ?, ?)',
            )
            .run(gid, code, credential.uid, Date.now() + INVITE_TTL);
          this.pendingInvites.set(fd, code);
          return StoreResult.ok();
        } catch {
          return StoreResult.error('already exists');
        }
      });
    }

    if (field.startsWith('invites/')) {
      return this.redeemInvite(gid, credential.uid, rest.rest(1));
    }

    if (field.startsWith('applications/')) {
      return this.writeApplication(gid, credential.uid, rest.rest(1), data);
    }

    return StoreResult.error('permission denied');
  }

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

  private writeMember(
    gid: string,
    actor: string,
    rest: Path,
    data: Bytes,
  ): StoreResult<void> {
    if (rest.length !== 1) return StoreResult.error('not found');
    const target = rest.at(0);
    if (target === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (target === group.owner) return StoreResult.error('permission denied');
    if (this.roleOf(gid, target) === undefined)
      return StoreResult.error('not found');
    if (target === actor) return StoreResult.error('permission denied');

    const payload = Bytes2JSON<Record<string, unknown>>(data);
    const roleName = payload?.['role'];
    if (typeof roleName !== 'string')
      return StoreResult.error('invalid argument');
    const settings = this.settings(gid);
    if (settings.roles[roleName] === undefined)
      return StoreResult.error('invalid argument');
    if (roleName === OWNER || roleName === settings.nonMemberRole)
      return StoreResult.error('permission denied');
    if (!this.canWriteMemberRole(gid, actor, target, roleName))
      return StoreResult.error('permission denied');

    return this.runTransaction(() => {
      this.index
        .prepare('UPDATE members SET role = ? WHERE gid = ? AND uid = ?')
        .run(roleName, gid, target);
      return StoreResult.ok();
    });
  }

  private redeemInvite(
    gid: string,
    actor: string,
    rest: Path,
  ): StoreResult<void> {
    if (rest.length !== 1) return StoreResult.error('not found');
    const code = rest.at(0);
    if (code === undefined) return StoreResult.error('not found');
    if (this.roleOf(gid, actor) !== undefined)
      return StoreResult.error('already exists');
    const invite = this.invite(gid, code);
    if (invite === undefined) return StoreResult.error('not found');
    const settings = this.settings(gid);
    const roleName = settings.memberRole;
    if (settings.roles[roleName] === undefined)
      return StoreResult.error('invalid argument');

    return this.runTransaction(() => {
      // 事务内重新检查，保证一个 invite 只能兑换一次。
      if (this.roleOf(gid, actor) !== undefined)
        return StoreResult.error('already exists');
      if (this.invite(gid, code) === undefined)
        return StoreResult.error('not found');
      const currentSettings = this.settings(gid);
      const currentRole = currentSettings.memberRole;
      if (currentSettings.roles[currentRole] === undefined)
        return StoreResult.error('invalid argument');
      this.index
        .prepare('INSERT INTO members (gid, uid, role) VALUES (?, ?, ?)')
        .run(gid, actor, currentRole);
      this.index
        .prepare('DELETE FROM invites WHERE gid = ? AND code = ?')
        .run(gid, code);
      return StoreResult.ok();
    });
  }

  private writeApplication(
    gid: string,
    actor: string,
    rest: Path,
    data: Bytes,
  ): StoreResult<void> {
    if (rest.length !== 1) return StoreResult.error('not found');
    const target = rest.at(0);
    if (target === undefined) return StoreResult.error('not found');
    const payload = Bytes2JSON<Record<string, unknown>>(data);
    if (payload === undefined) return StoreResult.error('invalid argument');

    if (target === actor) {
      if (this.roleOf(gid, actor) !== undefined)
        return StoreResult.error('already exists');
      if (!this.can(gid, actor, 'applications.apply'))
        return StoreResult.error('permission denied');
      const status = payload['status'];
      if (status !== undefined && status !== 'pending')
        return StoreResult.error('invalid argument');
      return this.runTransaction(() => {
        this.index
          .prepare(
            'INSERT INTO applications (gid, uid, status) VALUES (?, ?, ?) ON CONFLICT(gid, uid) DO UPDATE SET status = excluded.status',
          )
          .run(gid, target, 'pending');
        return StoreResult.ok();
      });
    }

    if (!this.can(gid, actor, 'applications.manage'))
      return StoreResult.error('permission denied');
    const status = payload['status'];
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

  // ----- settings / owner

  private writeSettings(
    gid: string,
    actor: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const current = this.settings(gid);
    const payload = Bytes2JSON<Record<string, unknown>>(data);
    if (payload === undefined || typeof payload !== 'object')
      return StoreResult.error('invalid argument');

    const next = cloneSettings(current);
    let visibility = group.visibility;
    const visibilityPayload = payload['visibility'];
    if (visibilityPayload !== undefined) {
      if (visibilityPayload !== 'private' && visibilityPayload !== 'public')
        return StoreResult.error('invalid argument');
      if (!this.can(gid, actor, 'group.editSettings'))
        return StoreResult.error('permission denied');
      visibility = visibilityPayload;
    }

    if (
      payload['roles'] !== undefined ||
      payload['memberRole'] !== undefined ||
      payload['nonMemberRole'] !== undefined ||
      payload['formerOwnerRole'] !== undefined
    ) {
      if (!this.can(gid, actor, 'roles.manage'))
        return StoreResult.error('permission denied');
      const result = this.validateRoleTable(gid, group, actor, next, payload);
      if (!result.ok) return result;
    }

    return this.runTransaction(() => {
      this.index
        .prepare('UPDATE groups SET visibility = ? WHERE gid = ?')
        .run(visibility, gid);
      this.saveSettings(gid, next);
      return StoreResult.ok();
    });
  }

  private validateRoleTable(
    gid: string,
    group: GroupRow,
    actor: string,
    next: GroupSettings,
    payload: Record<string, unknown>,
  ): StoreResult<void> {
    const rawRoles = payload['roles'];
    if (rawRoles !== undefined) {
      if (rawRoles === undefined || typeof rawRoles !== 'object')
        return StoreResult.error('invalid argument');
      for (const [name, rawRole] of Object.entries(
        rawRoles as Record<string, unknown>,
      )) {
        if (name === OWNER) {
          const current = JSON.stringify(next.roles[OWNER]);
          if (JSON.stringify(rawRole) !== current)
            return StoreResult.error('permission denied');
          continue;
        }
        const parsed = parseRole(rawRole);
        if (parsed === undefined || !validRoleName(name))
          return StoreResult.error('invalid argument');
        if (parsed.rank >= 1000) return StoreResult.error('invalid argument');

        const existing = next.roles[name];
        if (existing === undefined) {
          if (actor !== group.owner) {
            if (parsed.rank >= this.actorRank(gid, actor))
              return StoreResult.error('permission denied');
            if (
              !parsed.permissions.every((permission) =>
                this.can(gid, actor, permission),
              )
            )
              return StoreResult.error('permission denied');
          }
        } else {
          if (actor !== group.owner) {
            if (existing.rank >= this.actorRank(gid, actor))
              return StoreResult.error('permission denied');
            if (parsed.rank >= this.actorRank(gid, actor))
              return StoreResult.error('permission denied');
            if (
              !parsed.permissions.every((permission) =>
                this.can(gid, actor, permission),
              )
            )
              return StoreResult.error('permission denied');
          }
        }
        next.roles[name] = parsed;
      }
    }

    const ranks = new Set<number>();
    for (const [name, def] of Object.entries(next.roles)) {
      if (name === OWNER) continue;
      if (ranks.has(def.rank)) return StoreResult.error('invalid argument');
      ranks.add(def.rank);
    }

    const memberRole = payload['memberRole'];
    if (memberRole !== undefined) {
      if (typeof memberRole !== 'string')
        return StoreResult.error('invalid argument');
      if (
        memberRole === OWNER ||
        memberRole === next.nonMemberRole ||
        next.roles[memberRole] === undefined
      )
        return StoreResult.error('invalid argument');
      if (!this.canAssignRole(gid, actor, memberRole))
        return StoreResult.error('permission denied');
      next.memberRole = memberRole;
    }

    const nonMemberRole = payload['nonMemberRole'];
    if (nonMemberRole !== undefined) {
      if (actor !== group.owner) return StoreResult.error('permission denied');
      if (typeof nonMemberRole !== 'string')
        return StoreResult.error('invalid argument');
      if (
        nonMemberRole === OWNER ||
        nonMemberRole === next.memberRole ||
        next.roles[nonMemberRole] === undefined
      )
        return StoreResult.error('invalid argument');
      const used = this.index
        .prepare('SELECT 1 FROM members WHERE gid = ? AND role = ? LIMIT 1')
        .get(gid, nonMemberRole);
      if (used !== undefined) return StoreResult.error('already exists');
      next.nonMemberRole = nonMemberRole;
    }

    const formerOwnerRole = payload['formerOwnerRole'];
    if (formerOwnerRole !== undefined) {
      if (actor !== group.owner) return StoreResult.error('permission denied');
      if (typeof formerOwnerRole !== 'string')
        return StoreResult.error('invalid argument');
      if (
        formerOwnerRole === OWNER ||
        formerOwnerRole === next.nonMemberRole ||
        next.roles[formerOwnerRole] === undefined
      )
        return StoreResult.error('invalid argument');
      next.formerOwnerRole = formerOwnerRole;
    }

    return StoreResult.ok();
  }

  private transferOwner(
    gid: string,
    actor: string,
    data: Bytes,
  ): StoreResult<void> {
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (!this.can(gid, actor, 'owner.transfer'))
      return StoreResult.error('permission denied');
    const payload = Bytes2JSON<Record<string, unknown>>(data);
    const target = payload?.['uid'];
    if (typeof target !== 'string')
      return StoreResult.error('invalid argument');
    if (target === actor) return StoreResult.error('invalid argument');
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
          "SELECT gid FROM groups WHERE visibility = 'public' ORDER BY gid",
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
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') {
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
    }

    if (field === 'members') {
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
    }

    if (field === 'messages') {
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
    }

    if (field === 'invites') {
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
    }

    if (field === 'applications') {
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
    }

    return StoreResult.error('not a directory');
  }

  // ----- close / getattr / unlink / rmdir

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    this.pendingCreates.delete(fd);
    this.pendingInvites.delete(fd);
    this.pendingMessages.delete(fd);
    return this.registry.unregisterHandle(fd);
  }

  async getattr(
    cred: Credential,
    storePath: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    const relative = storePath.relative;
    const key = relative.key();

    if (key === 'create' || key.startsWith('gidof/'))
      return StoreResult.ok({ type: 'f', size: 0 });
    if (key === 'discover' || key === '')
      return StoreResult.ok({ type: 'd', size: 0 });

    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const rest = relative.rest(1);
    const field = rest.key();

    if (field === '') {
      if (!this.can(gid, cred.uid, 'group.read'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }
    if (field === 'name' || field === 'gxid' || field === 'owner') {
      if (!this.can(gid, cred.uid, 'group.read'))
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
      if (!this.can(gid, cred.uid, 'group.readSettings'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    if (field === 'members') {
      if (!this.can(gid, cred.uid, 'members.read'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }
    if (field.startsWith('members/')) {
      if (!this.can(gid, cred.uid, 'members.read'))
        return StoreResult.error('permission denied');
      const target = rest.rest(1).at(0);
      if (target === undefined || this.roleOf(gid, target) === undefined)
        return StoreResult.error('not found');
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    if (field === 'messages') {
      if (!this.can(gid, cred.uid, 'messages.read'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }
    if (field.startsWith('messages/')) {
      if (!this.can(gid, cred.uid, 'messages.read'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    if (field === 'invites') {
      if (!this.can(gid, cred.uid, 'invites.manage'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }
    if (field.startsWith('invites/')) {
      if (!this.can(gid, cred.uid, 'invites.manage'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    if (field === 'applications') {
      if (!this.can(gid, cred.uid, 'applications.read'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'd', size: 0 });
    }
    if (field.startsWith('applications/')) {
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      if (target !== cred.uid && !this.can(gid, cred.uid, 'applications.read'))
        return StoreResult.error('permission denied');
      return StoreResult.ok({ type: 'f', size: 0 });
    }
    return StoreResult.error('not found');
  }

  async unlink(
    cred: Credential,
    storePath: StorePath,
  ): Promise<StoreResult<void>> {
    const relative = storePath.relative;
    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    const rest = relative.rest(1);
    const field = rest.key();

    if (field.startsWith('members/')) {
      if (rest.length !== 2) return StoreResult.error('not found');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      if (target === group.owner) return StoreResult.error('permission denied');
      if (this.roleOf(gid, target) === undefined)
        return StoreResult.error('not found');
      if (target === cred.uid) {
        if (!this.can(gid, cred.uid, 'members.leave'))
          return StoreResult.error('permission denied');
      } else if (!this.canManageMember(gid, cred.uid, target)) {
        return StoreResult.error('permission denied');
      }
      return this.runTransaction(() => {
        this.index
          .prepare('DELETE FROM members WHERE gid = ? AND uid = ?')
          .run(gid, target);
        return StoreResult.ok();
      });
    }

    if (field.startsWith('invites/')) {
      if (!this.can(gid, cred.uid, 'invites.manage'))
        return StoreResult.error('permission denied');
      const code = rest.rest(1).at(0);
      if (code === undefined) return StoreResult.error('not found');
      return this.runTransaction(() => {
        this.index
          .prepare('DELETE FROM invites WHERE gid = ? AND code = ?')
          .run(gid, code);
        return StoreResult.ok();
      });
    }

    if (field.startsWith('applications/')) {
      if (rest.length !== 2) return StoreResult.error('not found');
      const target = rest.rest(1).at(0);
      if (target === undefined) return StoreResult.error('not found');
      if (
        target !== cred.uid &&
        !this.can(gid, cred.uid, 'applications.manage')
      )
        return StoreResult.error('permission denied');
      if (this.application(gid, target) === undefined)
        return StoreResult.error('not found');
      return this.runTransaction(() => {
        this.index
          .prepare('DELETE FROM applications WHERE gid = ? AND uid = ?')
          .run(gid, target);
        return StoreResult.ok();
      });
    }

    return StoreResult.error('permission denied');
  }

  async rmdir(
    cred: Credential,
    storePath: StorePath,
  ): Promise<StoreResult<void>> {
    const relative = storePath.relative;
    if (relative.length !== 1) return StoreResult.error('permission denied');
    const gid = relative.at(0);
    if (gid === undefined) return StoreResult.error('not found');
    const group = this.group(gid);
    if (group === undefined) return StoreResult.error('not found');
    if (!this.can(gid, cred.uid, 'group.dissolve'))
      return StoreResult.error('permission denied');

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

  async rename(
    _cred: Credential,
    _from: StorePath,
    _to: StorePath,
  ): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }

  async mkdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.error('permission denied');
  }
}
