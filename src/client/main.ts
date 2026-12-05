import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import * as readline from 'node:readline/promises';

/**
 * xwechat 的交互式 CLI 客户端。
 *
 * 只走 gateway 的 NDJSON 协议，不直接碰 kernel：
 *   node dist/client.js [--token-file <path>] [--no-token]
 *
 * 参数/环境变量：
 *   --token-file / XWECHAT_TOKEN_FILE  登录后存 token，启动时 continue 自动登录
 *   --no-token                        禁用 token 文件
 *   XWECHAT_GATEWAY_HOST              默认 127.0.0.1
 *   XWECHAT_GATEWAY_PORT              默认 3081
 */

type Failure = { readonly ok: false; readonly error: string };
type Success<T> = { readonly ok: true; readonly value: T };
type Outcome<T> = Success<T> | Failure;

type Credential = { readonly uid: string; readonly token: string };
type StorePathWire = { readonly absolute: string; readonly relative: string };
type Options = { readonly read: boolean; readonly write: boolean };
type ReadDirOptions = { readonly offset: number; readonly limit: number };
const READ_DIR_ALL: ReadDirOptions = {
  offset: 0,
  limit: Number.MAX_SAFE_INTEGER,
};

const GROUP_ID_COMMANDS = new Set([
  'ginfo',
  'gget',
  'gname',
  'ggxid',
  'gsettings',
  'gmembers',
  'gmember',
  'gadd',
  'gremove',
  'gowner',
  'gsend',
  'gmsgs',
  'gmsg',
  'ginvite',
  'ginvs',
  'ginv',
  'grevoke',
  'gjoin',
  'gapply',
  'gapps',
  'gapp',
  'gapprove',
  'greject',
  'gleave',
  'gdelete',
]);
type WireBytes = { readonly __bytes: 'Bytes'; readonly data: string };

type InnerResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

type OuterResult =
  | { readonly ok: true; readonly value: InnerResult }
  | { readonly ok: false; readonly error: string };

type Frame =
  | {
      readonly kind: 'return';
      readonly id: string;
      readonly result: OuterResult;
    }
  | { readonly kind: 'error'; readonly error: string };

function ok<T>(value: T): Success<T> {
  return { ok: true, value };
}

function fail<T>(error: string): Outcome<T> {
  return { ok: false, error };
}

function target(path: string): StorePathWire {
  return { absolute: path, relative: path };
}

function encodeBytes(bytes: Uint8Array): WireBytes {
  return {
    __bytes: 'Bytes',
    data: Buffer.from(bytes).toString('base64'),
  };
}

function decodeBytes(value: unknown): Uint8Array | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (record['__bytes'] !== 'Bytes') return undefined;
  if (typeof record['data'] !== 'string') return undefined;
  return Buffer.from(record['data'], 'base64');
}

function textOf(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('utf8');
}

function bytesOf(text: string): Uint8Array {
  return Buffer.from(text, 'utf8');
}

type StoredToken = { readonly uid: string; readonly token: string };

type RunOptions = {
  readonly tokenFile?: string;
  readonly help: boolean;
  readonly error?: string;
};

function parseRunOptions(argv: readonly string[]): RunOptions {
  let tokenFile: string | undefined = process.env['XWECHAT_TOKEN_FILE'];
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) continue;

    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--no-token') {
      tokenFile = undefined;
      continue;
    }
    if (arg === '--token-file') {
      const next = argv[index + 1];
      if (next === undefined || next === '') {
        return { help, error: '--token-file needs a path' };
      }
      tokenFile = next;
      index += 1;
      continue;
    }
    if (arg.startsWith('--token-file=')) {
      const value = arg.slice('--token-file='.length);
      if (value === '') return { help, error: '--token-file needs a path' };
      tokenFile = value;
      continue;
    }
    return { help, error: `unknown argument: ${arg}` };
  }

  return tokenFile === undefined
    ? { help }
    : { help, tokenFile: expandHome(tokenFile) };
}

function expandHome(file: string): string {
  if (file === '~') return os.homedir();
  if (file.startsWith('~/')) return path.join(os.homedir(), file.slice(2));
  return file;
}

function loadTokenFile(file: string): StoredToken | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (parsed === undefined || typeof parsed !== 'object') return undefined;
    const record = parsed as Record<string, unknown>;
    const uid = record['uid'];
    const token = record['token'];
    if (typeof uid !== 'string' || typeof token !== 'string') return undefined;
    return { uid, token };
  } catch {
    return undefined;
  }
}

function saveTokenFile(file: string, credential: Credential): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({ uid: credential.uid, token: credential.token }),
      { mode: 0o600 },
    );
    fs.chmodSync(file, 0o600);
  } catch (error) {
    process.stderr.write(`warning: cannot save token file: ${String(error)}\n`);
  }
}

function clearTokenFile(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    /* ignore */
  }
}

class GatewayClient {
  private readonly socket: net.Socket;
  private readonly pending = new Map<string, (result: OuterResult) => void>();
  private buffer = '';
  private sequence = 0;

  private constructor(socket: net.Socket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => this.consume(chunk));
    socket.on('close', () => this.failPending());
    socket.on('error', () => this.failPending());
  }

  static connect(host: string, port: number): Promise<GatewayClient | string> {
    return new Promise((resolve) => {
      const socket = net.createConnection({ host, port });
      socket.setEncoding('utf8');

      const timer = setTimeout(() => {
        socket.destroy();
        resolve(`connect timeout: ${host}:${port}`);
      }, 5000);

      const onError = (error: Error) => {
        clearTimeout(timer);
        socket.off('connect', onConnect);
        resolve(error.message);
      };

      const onConnect = () => {
        clearTimeout(timer);
        socket.off('error', onError);
        resolve(new GatewayClient(socket));
      };

      socket.once('connect', onConnect);
      socket.once('error', onError);
    });
  }

  close(): void {
    this.socket.end();
  }

  async open(
    path: string,
    options: Options,
    credential?: Credential,
  ): Promise<Outcome<string>> {
    const inner = unwrap(
      await this.call(
        { name: 'open', args: [target(path), options] },
        credential,
      ),
    );
    if (!inner.ok) return inner;
    return typeof inner.value === 'string'
      ? ok(inner.value)
      : fail('invalid open response');
  }

  async read(fd: string): Promise<Outcome<Uint8Array>> {
    const inner = unwrap(
      await this.call({
        name: 'read',
        args: [fd, { offset: 0, limit: 1 << 20 }],
      }),
    );
    if (!inner.ok) return inner;
    const bytes = decodeBytes(inner.value);
    return bytes === undefined ? fail('invalid read response') : ok(bytes);
  }

  async write(fd: string, bytes: Uint8Array): Promise<Outcome<void>> {
    const inner = unwrap(
      await this.call({
        name: 'write',
        args: [fd, encodeBytes(bytes), { append: false }],
      }),
    );
    return inner.ok ? ok(undefined) : inner;
  }

  async closeFd(fd: string): Promise<Outcome<void>> {
    const inner = unwrap(await this.call({ name: 'close', args: [fd] }));
    return inner.ok ? ok(undefined) : inner;
  }

  async unlink(path: string, credential?: Credential): Promise<Outcome<void>> {
    const inner = unwrap(
      await this.call({ name: 'unlink', args: [target(path)] }, credential),
    );
    return inner.ok ? ok(undefined) : inner;
  }

  async rmdir(path: string, credential?: Credential): Promise<Outcome<void>> {
    const inner = unwrap(
      await this.call({ name: 'rmdir', args: [target(path)] }, credential),
    );
    return inner.ok ? ok(undefined) : inner;
  }

  async readdir(
    fd: string,
    options: ReadDirOptions,
  ): Promise<Outcome<string[]>> {
    const inner = unwrap(
      await this.call({ name: 'readdir', args: [fd, options] }),
    );
    if (!inner.ok) return inner;
    if (!Array.isArray(inner.value)) return fail('invalid readdir response');
    return ok(
      inner.value.filter((name): name is string => typeof name === 'string'),
    );
  }

  private call(
    request: unknown,
    credential?: Credential,
  ): Promise<OuterResult> {
    return new Promise((resolve) => {
      if (this.socket.destroyed) {
        resolve({ ok: false, error: 'gateway disconnected' });
        return;
      }

      this.sequence += 1;
      const id = String(this.sequence);
      this.pending.set(id, (result) => {
        this.pending.delete(id);
        resolve(result);
      });

      const frame: Record<string, unknown> = { kind: 'call', id, request };
      if (credential !== undefined) frame['credential'] = credential;

      try {
        this.socket.write(`${JSON.stringify(frame)}\n`);
      } catch {
        this.pending.delete(id);
        resolve({ ok: false, error: 'gateway write failed' });
      }
    });
  }

  private consume(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const index = this.buffer.indexOf('\n');
      if (index === -1) return;
      const line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      if (line.trim() !== '') this.dispatch(line);
    }
  }

  private dispatch(line: string): void {
    try {
      const frame = JSON.parse(line) as Frame;
      if (frame.kind === 'return') {
        this.pending.get(frame.id)?.(frame.result);
        return;
      }
      this.failPending();
    } catch {
      this.failPending();
    }
  }

  private failPending(): void {
    for (const [id, settle] of [...this.pending]) {
      this.pending.delete(id);
      settle({ ok: false, error: 'gateway disconnected' });
    }
  }
}

function unwrap(result: OuterResult): InnerResult {
  if (!result.ok) return { ok: false, error: result.error };
  return result.value;
}

class App {
  private session: Credential | undefined;

  constructor(
    private readonly client: GatewayClient,
    private readonly tokenFile: string | undefined,
  ) {}

  async restore(): Promise<void> {
    const file = this.tokenFile;
    if (file === undefined) return;

    const saved = loadTokenFile(file);
    if (saved === undefined) return;

    const resumed = await this.continueSession(saved);
    if (!resumed.ok) {
      process.stderr.write(`stored token ignored: ${resumed.error}\n`);
      return;
    }

    this.setSession(resumed.value);
    process.stdout.write(`resumed uid=${resumed.value.uid}\n`);
  }

  private setSession(session: Credential): void {
    this.session = session;
    if (this.tokenFile !== undefined) saveTokenFile(this.tokenFile, session);
  }

  help(): void {
    process.stdout.write(
      [
        'account:',
        '  register <password> [uxid]      注册，uid 由服务端生成',
        '  login <uid|uxid> <password>     登录',
        '  whoami                          查看当前 uid',
        '  get <uxid|nickname|email>       读取本人字段',
        '  set <uxid|nickname|email> <v>   写本人字段',
        '  passwd <new-password>           修改密码',
        '  ls                              列出账号 uid',
        '  logout                          注销当前 token',
        '  rmaccount                       删除当前账号',
        'group:',
        '  gcreate                         原子创建群，返回 gid',
        '  gls                             我加入的群',
        '  gdiscover                       可发现的群',
        '  ginfo <gid>                     群内节点',
        '  gget <gid> <name|gxid|owner|settings>',
        '  gname <gid> <name>              改群名',
        '  ggxid <gid> <gxid>              设置群辨识 id',
        '  gsettings <gid> <json>          改 visibility/join',
        '  gmembers <gid>                  成员列表',
        '  gmember <gid> <uid>             查成员角色',
        '  gadd <gid> <uid> [admin|member] 加成员',
        '  gremove <gid> <uid>             移除成员',
        '  gowner <gid> <uid>              转让群主',
        '  gsend <gid> <body>              发消息',
        '  gmsgs <gid> [offset] [limit]    消息 mid 分页',
        '  gmsg <gid> <mid>                读消息',
        '  ginvite <gid> [admin|member]    创建单次邀请码',
        '  ginvs <gid>                     邀请码列表',
        '  ginv <gid> <code>               邀请码详情',
        '  grevoke <gid> <code>            撤销邀请码',
        '  gjoin <gid> [code]              加入群',
        '  gapply <gid>                    申请加入',
        '  gapps <gid>                     申请列表',
        '  gapp <gid> <uid>                申请状态',
        '  gapprove <gid> <uid>            批准申请',
        '  greject <gid> <uid>             拒绝申请',
        '  gleave <gid>                    退出群',
        '  gdelete <gid>                   解散群',
        '  help                            显示帮助',
        '  quit                            退出',
        '',
      ].join('\n'),
    );
  }

  async execute(line: string): Promise<boolean> {
    const parts = line.trim().split(/\s+/);
    const command = parts[0];
    if (command === undefined || command === '') return true;

    if (GROUP_ID_COMMANDS.has(command) && parts[1] !== undefined) {
      const resolved = await this.resolveGroup(parts[1]);
      if (resolved !== undefined) parts[1] = resolved;
    }

    switch (command) {
      case 'help':
        this.help();
        return true;
      case 'quit':
      case 'exit':
        return false;
      case 'register':
        await this.register(parts[1], parts[2]);
        return true;
      case 'login':
        await this.login(parts[1], parts.slice(2).join(' '));
        return true;
      case 'whoami':
        await this.whoami();
        return true;
      case 'get':
        await this.get(parts[1]);
        return true;
      case 'set':
        await this.set(parts[1], parts.slice(2).join(' '));
        return true;
      case 'passwd':
        await this.passwd(parts.slice(1).join(' '));
        return true;
      case 'ls':
        await this.list();
        return true;
      case 'logout':
        await this.logout();
        return true;
      case 'rmaccount':
        await this.removeAccount();
        return true;
      case 'gcreate':
        await this.gcreate();
        return true;
      case 'gls':
        await this.glist('/group');
        return true;
      case 'gdiscover':
        await this.glist('/group/discover');
        return true;
      case 'ginfo':
        await this.ginfo(parts[1]);
        return true;
      case 'gget':
        await this.gget(parts[1], parts[2]);
        return true;
      case 'gname':
        await this.gwrite(parts[1], 'name', parts.slice(2).join(' '));
        return true;
      case 'ggxid':
        await this.gwrite(parts[1], 'gxid', parts[2] ?? '');
        return true;
      case 'gsettings':
        await this.gsettings(parts[1], parts.slice(2).join(' '));
        return true;
      case 'gmembers':
        await this.gmembers(parts[1]);
        return true;
      case 'gmember':
        await this.gmember(parts[1], parts[2]);
        return true;
      case 'gadd':
        await this.gadd(parts[1], parts[2], parts[3]);
        return true;
      case 'gremove':
        await this.gremove(parts[1], parts[2]);
        return true;
      case 'gowner':
        await this.gowner(parts[1], parts[2]);
        return true;
      case 'gsend':
        await this.gsend(parts[1], parts.slice(2).join(' '));
        return true;
      case 'gmsgs':
        await this.gmsgs(parts[1], parts[2], parts[3]);
        return true;
      case 'gmsg':
        await this.gmsg(parts[1], parts[2]);
        return true;
      case 'ginvite':
        await this.ginvite(parts[1], parts[2]);
        return true;
      case 'ginvs':
        await this.ginvites(parts[1]);
        return true;
      case 'ginv':
        await this.ginviteInfo(parts[1], parts[2]);
        return true;
      case 'grevoke':
        await this.grevoke(parts[1], parts[2]);
        return true;
      case 'gjoin':
        await this.gjoin(parts[1], parts[2]);
        return true;
      case 'gapply':
        await this.gapply(parts[1]);
        return true;
      case 'gapps':
        await this.gapplications(parts[1]);
        return true;
      case 'gapp':
        await this.gapplication(parts[1], parts[2]);
        return true;
      case 'gapprove':
        await this.greview(parts[1], parts[2], 'approved');
        return true;
      case 'greject':
        await this.greview(parts[1], parts[2], 'rejected');
        return true;
      case 'gleave':
        await this.gleave(parts[1]);
        return true;
      case 'gdelete':
        await this.gdelete(parts[1]);
        return true;
      default:
        this.error(`unknown command: ${command}`);
        return true;
    }
  }

  private async register(
    password: string | undefined,
    uxid: string | undefined,
  ): Promise<void> {
    if (password === undefined || password === '') {
      this.error('usage: register <password> [uxid]');
      return;
    }

    const token = await this.guestToken();
    if (!token.ok) return this.report(token);

    const credential: Credential = { uid: '', token: token.value };
    const fd = await this.client.open(
      '/account/register',
      { read: false, write: true },
      credential,
    );
    if (!fd.ok) return this.report(fd);

    const written = await this.client.write(
      fd.value,
      bytesOf(
        JSON.stringify(uxid === undefined ? { password } : { password, uxid }),
      ),
    );
    const closed = await this.client.closeFd(fd.value);
    if (!written.ok) return this.report(written);
    if (!closed.ok) return this.report(closed);

    const session = await this.continueSession(credential);
    if (!session.ok) return this.report(session);

    this.setSession(session.value);
    process.stdout.write(`registered uid=${session.value.uid}\n`);
  }

  private async login(
    uid: string | undefined,
    password: string,
  ): Promise<void> {
    if (uid === undefined || uid === '') {
      this.error('usage: login <uid> <password>');
      return;
    }
    if (password === '') {
      this.error('password required');
      return;
    }

    const token = await this.guestToken();
    if (!token.ok) return this.report(token);

    const guest: Credential = { uid: '', token: token.value };
    const resolved = await this.readTextPath(`/account/uidof/${uid}`, guest);
    const targetUid = resolved.ok ? resolved.value : uid;
    const credential: Credential = { uid: targetUid, token: token.value };
    const fd = await this.client.open(
      '/account/login',
      { read: false, write: true },
      credential,
    );
    if (!fd.ok) return this.report(fd);

    const written = await this.client.write(
      fd.value,
      bytesOf(JSON.stringify({ password })),
    );
    const closed = await this.client.closeFd(fd.value);
    if (!written.ok) return this.report(written);
    if (!closed.ok) return this.report(closed);

    const session = await this.continueSession(credential);
    if (!session.ok) return this.report(session);

    this.setSession(session.value);
    process.stdout.write(`logged in uid=${session.value.uid}\n`);
  }

  private async whoami(): Promise<void> {
    const session = this.session;
    if (session === undefined) return this.error('not logged in');

    const current = await this.continueSession(session);
    if (!current.ok) return this.report(current);

    this.setSession(current.value);
    process.stdout.write(`uid=${current.value.uid}\n`);
  }

  private async get(field: string | undefined): Promise<void> {
    if (field !== 'uxid' && field !== 'nickname' && field !== 'email') {
      this.error('usage: get <uxid|nickname|email>');
      return;
    }

    const session = this.session;
    if (session === undefined) return this.error('not logged in');

    const fd = await this.client.open(
      `/account/${session.uid}/${field}`,
      { read: true, write: false },
      session,
    );
    if (!fd.ok) return this.report(fd);

    const read = await this.client.read(fd.value);
    const closed = await this.client.closeFd(fd.value);
    if (!read.ok) return this.report(read);
    if (!closed.ok) return this.report(closed);

    process.stdout.write(`${field}=${textOf(read.value)}\n`);
  }

  private async set(field: string | undefined, value: string): Promise<void> {
    if (field !== 'uxid' && field !== 'nickname' && field !== 'email') {
      this.error('usage: set <uxid|nickname|email> <value>');
      return;
    }

    const session = this.session;
    if (session === undefined) return this.error('not logged in');

    const fd = await this.client.open(
      `/account/${session.uid}/${field}`,
      { read: true, write: true },
      session,
    );
    if (!fd.ok) return this.report(fd);

    const written = await this.client.write(fd.value, bytesOf(value));
    const closed = await this.client.closeFd(fd.value);
    if (!written.ok) return this.report(written);
    if (!closed.ok) return this.report(closed);

    process.stdout.write(`${field} updated\n`);
  }

  private async passwd(password: string): Promise<void> {
    if (password === '') {
      this.error('usage: passwd <new-password>');
      return;
    }

    const session = this.session;
    if (session === undefined) return this.error('not logged in');

    const fd = await this.client.open(
      `/account/${session.uid}/password`,
      { read: false, write: true },
      session,
    );
    if (!fd.ok) return this.report(fd);

    const written = await this.client.write(fd.value, bytesOf(password));
    const closed = await this.client.closeFd(fd.value);
    if (!written.ok) return this.report(written);
    if (!closed.ok) return this.report(closed);

    process.stdout.write('password updated\n');
  }

  private async list(): Promise<void> {
    const session = this.session;
    if (session === undefined) return this.error('not logged in');

    const fd = await this.client.open(
      '/account',
      { read: true, write: false },
      session,
    );
    if (!fd.ok) return this.report(fd);

    const listed = await this.client.readdir(fd.value, READ_DIR_ALL);
    const closed = await this.client.closeFd(fd.value);
    if (!listed.ok) return this.report(listed);
    if (!closed.ok) return this.report(closed);

    process.stdout.write(
      listed.value.length === 0
        ? '(no accounts)\n'
        : `accounts: ${listed.value.join(' ')}\n`,
    );
  }

  private requireSession(): Credential | undefined {
    if (this.session === undefined) {
      this.error('not logged in');
      return undefined;
    }
    return this.session;
  }

  /** 客户端允许输入 gid 或 gxid；先查 gidof，查不到就当作 gid。 */
  private async resolveGroup(identifier: string): Promise<string | undefined> {
    const session = this.session;
    if (session === undefined) return identifier;
    const found = await this.readTextPath(
      `/group/gidof/${identifier}`,
      session,
    );
    return found.ok ? found.value : identifier;
  }

  private async readTextPath(
    path: string,
    credential: Credential,
  ): Promise<Outcome<string>> {
    const fd = await this.client.open(
      path,
      { read: true, write: false },
      credential,
    );
    if (!fd.ok) return fd;

    const read = await this.client.read(fd.value);
    const closed = await this.client.closeFd(fd.value);
    if (!read.ok) return read;
    if (!closed.ok) return closed;
    return ok(textOf(read.value));
  }

  private async readJsonPath<T>(
    path: string,
    credential: Credential,
  ): Promise<Outcome<T>> {
    const text = await this.readTextPath(path, credential);
    if (!text.ok) return text;

    try {
      return ok(JSON.parse(text.value) as T);
    } catch {
      return fail('invalid json response');
    }
  }

  private async readDirPath(
    path: string,
    credential: Credential,
    options: ReadDirOptions = READ_DIR_ALL,
  ): Promise<Outcome<string[]>> {
    const fd = await this.client.open(
      path,
      { read: true, write: false },
      credential,
    );
    if (!fd.ok) return fd;

    const listed = await this.client.readdir(fd.value, options);
    const closed = await this.client.closeFd(fd.value);
    if (!listed.ok) return listed;
    if (!closed.ok) return closed;
    return listed;
  }

  private async writeTextPath(
    path: string,
    credential: Credential,
    text: string,
  ): Promise<Outcome<void>> {
    const fd = await this.client.open(
      path,
      { read: false, write: true },
      credential,
    );
    if (!fd.ok) return fd;

    const written = await this.client.write(fd.value, bytesOf(text));
    const closed = await this.client.closeFd(fd.value);
    if (!written.ok) return written;
    if (!closed.ok) return closed;
    return ok(undefined);
  }

  private async writeJsonPath(
    path: string,
    credential: Credential,
    payload: unknown,
  ): Promise<Outcome<void>> {
    return this.writeTextPath(path, credential, JSON.stringify(payload));
  }

  private async writeAndReadJson<T>(
    path: string,
    credential: Credential,
    payload: unknown,
  ): Promise<Outcome<T>> {
    const fd = await this.client.open(
      path,
      { read: true, write: true },
      credential,
    );
    if (!fd.ok) return fd;

    const written = await this.client.write(
      fd.value,
      bytesOf(JSON.stringify(payload)),
    );
    if (!written.ok) {
      await this.client.closeFd(fd.value);
      return written;
    }

    const read = await this.client.read(fd.value);
    const closed = await this.client.closeFd(fd.value);
    if (!read.ok) return read;
    if (!closed.ok) return closed;

    try {
      return ok(JSON.parse(textOf(read.value)) as T);
    } catch {
      return fail('invalid json response');
    }
  }

  private async gcreate(): Promise<void> {
    const session = this.requireSession();
    if (session === undefined) return;

    const created = await this.readJsonPath<{ gid: string }>(
      '/group/create',
      session,
    );
    if (!created.ok) return this.report(created);
    process.stdout.write(`group created gid=${created.value.gid}\n`);
  }

  private async glist(path: string): Promise<void> {
    const session = this.requireSession();
    if (session === undefined) return;

    const listed = await this.readDirPath(path, session);
    if (!listed.ok) return this.report(listed);
    process.stdout.write(
      listed.value.length === 0
        ? '(no groups)\n'
        : `groups: ${listed.value.join(' ')}\n`,
    );
  }

  private async ginfo(gid: string | undefined): Promise<void> {
    if (gid === undefined) return this.error('usage: ginfo <gid>');
    const session = this.requireSession();
    if (session === undefined) return;

    const listed = await this.readDirPath(`/group/${gid}`, session);
    if (!listed.ok) return this.report(listed);
    process.stdout.write(`nodes: ${listed.value.join(' ')}\n`);
  }

  private async gget(
    gid: string | undefined,
    field: string | undefined,
  ): Promise<void> {
    if (
      gid === undefined ||
      (field !== 'name' &&
        field !== 'gxid' &&
        field !== 'owner' &&
        field !== 'settings')
    ) {
      this.error('usage: gget <gid> <name|gxid|owner|settings>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const read = await this.readTextPath(`/group/${gid}/${field}`, session);
    if (!read.ok) return this.report(read);
    process.stdout.write(`${field}=${read.value}\n`);
  }

  private async gwrite(
    gid: string | undefined,
    field: 'name' | 'gxid',
    value: string,
  ): Promise<void> {
    if (gid === undefined) return this.error(`usage: ${field} <gid> <value>`);
    const session = this.requireSession();
    if (session === undefined) return;

    const written = await this.writeTextPath(
      `/group/${gid}/${field}`,
      session,
      value,
    );
    if (!written.ok) return this.report(written);
    process.stdout.write(`${field} updated\n`);
  }

  private async gsettings(
    gid: string | undefined,
    json: string,
  ): Promise<void> {
    if (gid === undefined || json === '') {
      this.error('usage: gsettings <gid> <json>');
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(json);
    } catch {
      this.error('settings must be valid json');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const written = await this.writeJsonPath(
      `/group/${gid}/settings`,
      session,
      payload,
    );
    if (!written.ok) return this.report(written);
    process.stdout.write('settings updated\n');
  }

  private async gmembers(gid: string | undefined): Promise<void> {
    if (gid === undefined) return this.error('usage: gmembers <gid>');
    const session = this.requireSession();
    if (session === undefined) return;

    const listed = await this.readDirPath(`/group/${gid}/members`, session);
    if (!listed.ok) return this.report(listed);
    process.stdout.write(
      listed.value.length === 0
        ? '(no members)\n'
        : `members: ${listed.value.join(' ')}\n`,
    );
  }

  private async gmember(
    gid: string | undefined,
    uid: string | undefined,
  ): Promise<void> {
    if (gid === undefined || uid === undefined) {
      this.error('usage: gmember <gid> <uid>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const role = await this.readTextPath(
      `/group/${gid}/members/${uid}`,
      session,
    );
    if (!role.ok) return this.report(role);
    process.stdout.write(`role=${role.value}\n`);
  }

  private async gadd(
    gid: string | undefined,
    uid: string | undefined,
    role: string | undefined,
  ): Promise<void> {
    if (gid === undefined || uid === undefined) {
      this.error('usage: gadd <gid> <uid> [admin|member]');
      return;
    }
    const memberRole = role ?? 'member';
    if (memberRole !== 'admin' && memberRole !== 'member') {
      this.error('role must be admin or member');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const written = await this.writeJsonPath(
      `/group/${gid}/members/${uid}`,
      session,
      { role: memberRole },
    );
    if (!written.ok) return this.report(written);
    process.stdout.write('member updated\n');
  }

  private async gremove(
    gid: string | undefined,
    uid: string | undefined,
  ): Promise<void> {
    if (gid === undefined || uid === undefined) {
      this.error('usage: gremove <gid> <uid>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const removed = await this.client.unlink(
      `/group/${gid}/members/${uid}`,
      session,
    );
    if (!removed.ok) return this.report(removed);
    process.stdout.write('member removed\n');
  }

  private async gowner(
    gid: string | undefined,
    uid: string | undefined,
  ): Promise<void> {
    if (gid === undefined || uid === undefined) {
      this.error('usage: gowner <gid> <uid>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const written = await this.writeJsonPath(`/group/${gid}/owner`, session, {
      uid,
    });
    if (!written.ok) return this.report(written);
    process.stdout.write('owner updated\n');
  }

  private async gsend(gid: string | undefined, body: string): Promise<void> {
    if (gid === undefined || body === '') {
      this.error('usage: gsend <gid> <body>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const sent = await this.writeAndReadJson<{ mid: string }>(
      `/group/${gid}/messages`,
      session,
      { body },
    );
    if (!sent.ok) return this.report(sent);
    process.stdout.write(`sent mid=${sent.value.mid}\n`);
  }

  private async gmsgs(
    gid: string | undefined,
    rawOffset: string | undefined,
    rawLimit: string | undefined,
  ): Promise<void> {
    if (gid === undefined) {
      this.error('usage: gmsgs <gid> [offset] [limit]');
      return;
    }
    const offset = rawOffset === undefined ? 0 : Number(rawOffset);
    const limit =
      rawLimit === undefined ? Number.MAX_SAFE_INTEGER : Number(rawLimit);
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limit) ||
      limit < 0
    ) {
      this.error('offset/limit must be non-negative integers');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const listed = await this.readDirPath(`/group/${gid}/messages`, session, {
      offset,
      limit,
    });
    if (!listed.ok) return this.report(listed);
    process.stdout.write(
      listed.value.length === 0
        ? '(no messages)\n'
        : `messages: ${listed.value.join(' ')}\n`,
    );
  }

  private async gmsg(
    gid: string | undefined,
    mid: string | undefined,
  ): Promise<void> {
    if (gid === undefined || mid === undefined) {
      this.error('usage: gmsg <gid> <mid>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const text = await this.readTextPath(
      `/group/${gid}/messages/${mid}`,
      session,
    );
    if (!text.ok) return this.report(text);
    process.stdout.write(`${text.value}\n`);
  }

  private async ginvite(
    gid: string | undefined,
    role: string | undefined,
  ): Promise<void> {
    if (gid === undefined) {
      this.error('usage: ginvite <gid> [admin|member]');
      return;
    }
    const inviteRole = role ?? 'member';
    if (inviteRole !== 'admin' && inviteRole !== 'member') {
      this.error('role must be admin or member');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const created = await this.writeAndReadJson<{ code: string }>(
      `/group/${gid}/invites`,
      session,
      { role: inviteRole },
    );
    if (!created.ok) return this.report(created);
    process.stdout.write(`invite code=${created.value.code}\n`);
  }

  private async ginvites(gid: string | undefined): Promise<void> {
    if (gid === undefined) return this.error('usage: ginvs <gid>');
    const session = this.requireSession();
    if (session === undefined) return;

    const listed = await this.readDirPath(`/group/${gid}/invites`, session);
    if (!listed.ok) return this.report(listed);
    process.stdout.write(
      listed.value.length === 0
        ? '(no invites)\n'
        : `invites: ${listed.value.join(' ')}\n`,
    );
  }

  private async ginviteInfo(
    gid: string | undefined,
    code: string | undefined,
  ): Promise<void> {
    if (gid === undefined || code === undefined) {
      this.error('usage: ginv <gid> <code>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const info = await this.readJsonPath<Record<string, unknown>>(
      `/group/${gid}/invites/${code}`,
      session,
    );
    if (!info.ok) return this.report(info);
    process.stdout.write(
      `invite role=${String(info.value['role'])} createdBy=${String(info.value['createdBy'])}\n`,
    );
  }

  private async grevoke(
    gid: string | undefined,
    code: string | undefined,
  ): Promise<void> {
    if (gid === undefined || code === undefined) {
      this.error('usage: grevoke <gid> <code>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const removed = await this.client.unlink(
      `/group/${gid}/invites/${code}`,
      session,
    );
    if (!removed.ok) return this.report(removed);
    process.stdout.write('invite revoked\n');
  }

  private async gjoin(
    gid: string | undefined,
    code: string | undefined,
  ): Promise<void> {
    if (gid === undefined) return this.error('usage: gjoin <gid> [code]');
    const session = this.requireSession();
    if (session === undefined) return;

    const payload = code === undefined ? {} : { code };
    const written = await this.writeJsonPath(
      `/group/${gid}/join`,
      session,
      payload,
    );
    if (!written.ok) return this.report(written);
    process.stdout.write('joined\n');
  }

  private async gapply(gid: string | undefined): Promise<void> {
    if (gid === undefined) return this.error('usage: gapply <gid>');
    const session = this.requireSession();
    if (session === undefined) return;

    const written = await this.writeJsonPath(
      `/group/${gid}/apply`,
      session,
      {},
    );
    if (!written.ok) return this.report(written);
    process.stdout.write('applied\n');
  }

  private async gapplications(gid: string | undefined): Promise<void> {
    if (gid === undefined) return this.error('usage: gapps <gid>');
    const session = this.requireSession();
    if (session === undefined) return;

    const listed = await this.readDirPath(
      `/group/${gid}/applications`,
      session,
    );
    if (!listed.ok) return this.report(listed);
    process.stdout.write(
      listed.value.length === 0
        ? '(no applications)\n'
        : `applications: ${listed.value.join(' ')}\n`,
    );
  }

  private async gapplication(
    gid: string | undefined,
    uid: string | undefined,
  ): Promise<void> {
    if (gid === undefined || uid === undefined) {
      this.error('usage: gapp <gid> <uid>');
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const status = await this.readTextPath(
      `/group/${gid}/applications/${uid}`,
      session,
    );
    if (!status.ok) return this.report(status);
    process.stdout.write(`status=${status.value}\n`);
  }

  private async greview(
    gid: string | undefined,
    uid: string | undefined,
    status: 'approved' | 'rejected',
  ): Promise<void> {
    if (gid === undefined || uid === undefined) {
      this.error(
        `usage: ${status === 'approved' ? 'gapprove' : 'greject'} <gid> <uid>`,
      );
      return;
    }
    const session = this.requireSession();
    if (session === undefined) return;

    const written = await this.writeJsonPath(
      `/group/${gid}/applications/${uid}`,
      session,
      { status },
    );
    if (!written.ok) return this.report(written);
    process.stdout.write(`${status}\n`);
  }

  private async gleave(gid: string | undefined): Promise<void> {
    if (gid === undefined) return this.error('usage: gleave <gid>');
    const session = this.requireSession();
    if (session === undefined) return;

    const written = await this.writeJsonPath(
      `/group/${gid}/leave`,
      session,
      {},
    );
    if (!written.ok) return this.report(written);
    process.stdout.write('left\n');
  }

  private async gdelete(gid: string | undefined): Promise<void> {
    if (gid === undefined) return this.error('usage: gdelete <gid>');
    const session = this.requireSession();
    if (session === undefined) return;

    const removed = await this.client.rmdir(`/group/${gid}`, session);
    if (!removed.ok) return this.report(removed);
    process.stdout.write('group deleted\n');
  }

  private async removeAccount(): Promise<void> {
    const session = this.requireSession();
    if (session === undefined) return;

    const removed = await this.client.rmdir(`/account/${session.uid}`, session);
    if (!removed.ok) return this.report(removed);

    this.session = undefined;
    if (this.tokenFile !== undefined) clearTokenFile(this.tokenFile);
    process.stdout.write('account deleted\n');
  }

  private async logout(): Promise<void> {
    const session = this.session;
    if (session === undefined) return this.error('not logged in');

    const fd = await this.client.open(
      '/account/logout',
      { read: false, write: true },
      session,
    );
    if (!fd.ok) return this.report(fd);

    const written = await this.client.write(fd.value, new Uint8Array());
    const closed = await this.client.closeFd(fd.value);
    if (!written.ok) return this.report(written);
    if (!closed.ok) return this.report(closed);

    this.session = undefined;
    if (this.tokenFile !== undefined) clearTokenFile(this.tokenFile);
    process.stdout.write('logged out\n');
  }

  private async guestToken(): Promise<Outcome<string>> {
    const fd = await this.client.open('/account/token', {
      read: true,
      write: false,
    });
    if (!fd.ok) return fd;

    const data = await this.readJson<{ token: string }>(fd.value);
    const closed = await this.client.closeFd(fd.value);
    if (!data.ok) return data;
    if (!closed.ok) return closed;
    if (typeof data.value.token !== 'string') return fail('invalid token');
    return ok(data.value.token);
  }

  private async continueSession(
    credential: Credential,
  ): Promise<Outcome<Credential>> {
    const fd = await this.client.open(
      '/account/continue',
      { read: true, write: false },
      credential,
    );
    if (!fd.ok) return fd;

    const data = await this.readJson<{ uid: string; token: string }>(fd.value);
    const closed = await this.client.closeFd(fd.value);
    if (!data.ok) return data;
    if (!closed.ok) return closed;
    if (
      typeof data.value.uid !== 'string' ||
      typeof data.value.token !== 'string'
    )
      return fail('invalid continue response');

    return ok({ uid: data.value.uid, token: data.value.token });
  }

  private async readJson<T>(fd: string): Promise<Outcome<T>> {
    const read = await this.client.read(fd);
    if (!read.ok) return read;

    try {
      return ok(JSON.parse(textOf(read.value)) as T);
    } catch {
      return fail('invalid json response');
    }
  }

  private report(failure: Failure): void {
    this.error(failure.error);
  }

  private error(message: string): void {
    process.stderr.write(`error: ${message}\n`);
  }
}

function usage(): void {
  process.stdout.write(
    [
      'usage: node dist/client.js [--token-file <path>] [--no-token]',
      '',
      '  --token-file <path>  登录/注册后把 {uid, token} 写到这里，启动时读它自动 continue',
      '  --no-token           禁用 token 文件',
      '  XWECHAT_TOKEN_FILE   等价于 --token-file',
      '',
    ].join('\n'),
  );
}

async function main(): Promise<number> {
  const options = parseRunOptions(process.argv.slice(2));
  if (options.error !== undefined) {
    process.stderr.write(`error: ${options.error}\n`);
    usage();
    return 2;
  }
  if (options.help) {
    usage();
    return 0;
  }

  const host = process.env['XWECHAT_GATEWAY_HOST'] ?? '127.0.0.1';
  const rawPort = process.env['XWECHAT_GATEWAY_PORT'] ?? '3081';
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`invalid XWECHAT_GATEWAY_PORT: ${rawPort}\n`);
    return 2;
  }

  const client = await GatewayClient.connect(host, port);
  if (typeof client === 'string') {
    process.stderr.write(
      `cannot connect to gateway ${host}:${port}: ${client}\n`,
    );
    return 2;
  }

  const app = new App(client, options.tokenFile);
  await app.restore();
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const prompt = process.stdin.isTTY ? 'xwechat> ' : '';

  process.stdout.write(`xwechat client -> ${host}:${port}\n`);
  app.help();

  for (;;) {
    let line: string;
    try {
      line = await rl.question(prompt);
    } catch {
      break;
    }
    if (!(await app.execute(line))) break;
  }

  rl.close();
  client.close();
  return 0;
}

void main().then((code) => {
  process.exitCode = code;
});
