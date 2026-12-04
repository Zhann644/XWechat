import { Buffer } from 'node:buffer';
import net from 'node:net';
import process from 'node:process';
import * as readline from 'node:readline/promises';

/**
 * xwechat 的交互式 CLI 客户端。
 *
 * 只走 gateway 的 NDJSON 协议，不直接碰 kernel：
 *   node dist/client.js
 *
 * 环境变量：
 *   XWECHAT_GATEWAY_HOST  默认 127.0.0.1
 *   XWECHAT_GATEWAY_PORT  默认 3081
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
    return bytes === undefined
      ? fail('invalid read response')
      : ok(bytes);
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
    const inner = unwrap(
      await this.call({ name: 'close', args: [fd] }),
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

  constructor(private readonly client: GatewayClient) {}

  help(): void {
    process.stdout.write(
      [
        'commands:',
        '  register <password>           注册，uid 由服务端生成',
        '  login <uid> <password>        登录',
        '  whoami                        查看当前 uid',
        '  get <nickname|email>          读取本人字段',
        '  set <nickname|email> <value>  写本人字段',
        '  passwd <new-password>         修改密码',
        '  ls                            列出账号 uid',
        '  logout                        注销当前 token',
        '  help                          显示帮助',
        '  quit                          退出',
        '',
      ].join('\n'),
    );
  }

  async execute(line: string): Promise<boolean> {
    const parts = line.trim().split(/\s+/);
    const command = parts[0];
    if (command === undefined || command === '') return true;

    switch (command) {
      case 'help':
        this.help();
        return true;
      case 'quit':
      case 'exit':
        return false;
      case 'register':
        await this.register(parts.slice(1).join(' '));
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
      default:
        this.error(`unknown command: ${command}`);
        return true;
    }
  }

  private async register(password: string): Promise<void> {
    if (password === '') {
      this.error('password required');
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
      bytesOf(JSON.stringify({ password })),
    );
    const closed = await this.client.closeFd(fd.value);
    if (!written.ok) return this.report(written);
    if (!closed.ok) return this.report(closed);

    const session = await this.continueSession(credential);
    if (!session.ok) return this.report(session);

    this.session = session.value;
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

    const credential: Credential = { uid, token: token.value };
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

    this.session = session.value;
    process.stdout.write(`logged in uid=${session.value.uid}\n`);
  }

  private async whoami(): Promise<void> {
    const session = this.session;
    if (session === undefined) return this.error('not logged in');

    const current = await this.continueSession(session);
    if (!current.ok) return this.report(current);

    this.session = current.value;
    process.stdout.write(`uid=${current.value.uid}\n`);
  }

  private async get(field: string | undefined): Promise<void> {
    if (field !== 'nickname' && field !== 'email') {
      this.error('usage: get <nickname|email>');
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

  private async set(
    field: string | undefined,
    value: string,
  ): Promise<void> {
    if (field !== 'nickname' && field !== 'email') {
      this.error('usage: set <nickname|email> <value>');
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

async function main(): Promise<number> {
  const host = process.env['XWECHAT_GATEWAY_HOST'] ?? '127.0.0.1';
  const rawPort = process.env['XWECHAT_GATEWAY_PORT'] ?? '3081';
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`invalid XWECHAT_GATEWAY_PORT: ${rawPort}\n`);
    return 2;
  }

  const client = await GatewayClient.connect(host, port);
  if (typeof client === 'string') {
    process.stderr.write(`cannot connect to gateway ${host}:${port}: ${client}\n`);
    return 2;
  }

  const app = new App(client);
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
