import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bytes, Bytes2JSON, JSON2Bytes } from '@kernel';
import { FrameSocket } from '../helpers/frames';
import { startKernel } from '../helpers/kernel';
import { waitFor } from '../helpers/time';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

type Inner = { ok: boolean; value?: unknown; error?: string };
type Frame = {
  kind: string;
  id?: string;
  error?: string;
  result?: { ok: boolean; value?: Inner; error?: string };
};

type Credential = { uid: string; token: string };

const target = (value: string) => ({ absolute: value, relative: value });

async function call(
  socket: FrameSocket,
  id: string,
  request: unknown,
  credential?: Credential,
): Promise<Inner> {
  const frame: Record<string, unknown> = { kind: 'call', id, request };
  if (credential !== undefined) frame['credential'] = credential;
  socket.send(frame);

  const reply = (await socket.read()) as Frame;
  assert.equal(reply.kind, 'return');
  assert.equal(reply.id, id);
  const result = reply.result;
  assert.ok(result);
  return result.value ?? { ok: false, error: 'missing result' };
}

async function open(
  socket: FrameSocket,
  id: string,
  path: string,
  options: { read: boolean; write: boolean },
  credential?: Credential,
): Promise<string> {
  const result = await call(
    socket,
    id,
    { name: 'open', args: [target(path), options] },
    credential,
  );
  assert.equal(result.ok, true);
  return result.value as string;
}

async function closeFd(
  socket: FrameSocket,
  id: string,
  fd: string,
): Promise<void> {
  const result = await call(socket, id, { name: 'close', args: [fd] });
  assert.equal(result.ok, true);
}

async function readJson(
  socket: FrameSocket,
  id: string,
  fd: string,
): Promise<Record<string, unknown>> {
  const result = await call(socket, id, {
    name: 'read',
    args: [fd, { offset: 0, limit: 1 << 20 }],
  });
  assert.equal(result.ok, true);
  const parsed = Bytes2JSON<Record<string, unknown>>(
    result.value as Uint8Array,
  );
  assert.ok(parsed);
  return parsed;
}

/** 游客领 token：不需要任何 credential。 */
async function guestToken(socket: FrameSocket): Promise<string> {
  const fd = await open(socket, 't-open', '/account/token', {
    read: true,
    write: false,
  });
  const data = await readJson(socket, 't-read', fd);
  await closeFd(socket, 't-close', fd);

  const token = data['token'] as string;
  assert.ok(token.length > 0);
  return token;
}

/** register：只写 password，uid 由 store 生成。 */
async function register(
  socket: FrameSocket,
  token: string,
  password: string,
): Promise<void> {
  const credential: Credential = { uid: '', token };
  const fd = await open(
    socket,
    'r-open',
    '/account/register',
    { read: false, write: true },
    credential,
  );
  const written = await call(
    socket,
    'r-write',
    {
      name: 'write',
      args: [fd, JSON2Bytes({ password }), { append: false }],
    },
    credential,
  );
  await closeFd(socket, 'r-close', fd);
  assert.equal(written.ok, true, `register failed: ${written.error ?? ''}`);
}

/** login：目标 uid 来自 credential，write 只传 password。 */
async function login(
  socket: FrameSocket,
  token: string,
  uid: string,
  password: string,
): Promise<Inner> {
  const credential: Credential = { uid, token };
  const fd = await open(
    socket,
    'l-open',
    '/account/login',
    { read: false, write: true },
    credential,
  );
  const written = await call(
    socket,
    'l-write',
    {
      name: 'write',
      args: [fd, JSON2Bytes({ password }), { append: false }],
    },
    credential,
  );
  await closeFd(socket, 'l-close', fd);
  return written;
}

/** 读 continue：gateway 捕获 uid + token 并缓存。 */
async function continueSession(
  socket: FrameSocket,
  token: string,
  uid = '',
): Promise<Record<string, unknown> | undefined> {
  const credential: Credential = { uid, token };
  const result = await call(
    socket,
    'c-open',
    {
      name: 'open',
      args: [target('/account/continue'), { read: true, write: false }],
    },
    credential,
  );
  if (!result.ok) return undefined;

  const data = await readJson(socket, 'c-read', result.value as string);
  await closeFd(socket, 'c-close', result.value as string);
  return data;
}

async function logout(
  socket: FrameSocket,
  uid: string,
  token: string,
): Promise<Inner> {
  const credential: Credential = { uid, token };
  const fd = await open(
    socket,
    'o-open',
    '/account/logout',
    { read: false, write: true },
    credential,
  );
  const written = await call(
    socket,
    'o-write',
    { name: 'write', args: [fd, Bytes.empty, { append: false }] },
    credential,
  );
  await closeFd(socket, 'o-close', fd);
  return written;
}

async function startGateway(
  socketPath: string,
): Promise<{ port: number; stop: () => void }> {
  let output = '';
  const child = spawn(process.execPath, ['dist/gateway.js'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      XWECHAT_SOCKET: socketPath,
      XWECHAT_GATEWAY_HOST: '127.0.0.1',
      XWECHAT_GATEWAY_PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    output += chunk;
  });

  await waitFor(
    () => /gateway listening on 127\.0\.0\.1:\d+/.test(output),
    'gateway listening',
  );
  const match = /gateway listening on 127\.0\.0\.1:(\d+)/.exec(output);
  assert.ok(match);
  return { port: Number(match[1]), stop: () => child.kill('SIGKILL') };
}

test(
  'gateway：游客 token → register/login 转正 → continue 捕获身份',
  { timeout: 60000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-gateway-'));
    const socketPath = path.join(dir, 'kernel.sock');
    const dbPath = path.join(dir, 'accounts.db');

    const kernel = await startKernel(repoRoot, socketPath, dbPath);
    const gateway = await startGateway(socketPath);
    const sockets: FrameSocket[] = [];

    t.after(() => {
      for (const socket of sockets) socket.close();
      gateway.stop();
      kernel.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const connect = async (): Promise<FrameSocket> => {
      const socket = await FrameSocket.connectTcp(gateway.port);
      sockets.push(socket);
      return socket;
    };

    // ----- alice：游客 token → register 转正 → continue 缓存
    const alice = await connect();
    const aliceToken = await guestToken(alice);
    await register(alice, aliceToken, 'secret');

    // register 后 uid 未知，用 uid='' 让 continue 从 token 反查
    const aliceSession = await continueSession(alice, aliceToken);
    assert.ok(aliceSession);
    if (!aliceSession) return;
    const aliceUid = aliceSession['uid'] as string;
    assert.ok(aliceUid.length > 0);
    assert.equal(aliceSession['token'], aliceToken);

    // gateway 已经缓存身份：不带 credential 也能读写
    const nickFd = await open(
      alice,
      'a-nick',
      `/account/${aliceUid}/nickname`,
      { read: true, write: true },
    );
    const wrote = await call(alice, 'a-write', {
      name: 'write',
      args: [nickFd, Bytes.from('Alice'), { append: false }],
    });
    assert.equal(wrote.ok, true);
    const nick = await call(alice, 'a-read', {
      name: 'read',
      args: [nickFd, { offset: 0, limit: 64 }],
    });
    assert.equal(nick.ok, true);
    assert.equal(Bytes.to(nick.value as Uint8Array), 'Alice');
    await closeFd(alice, 'a-close', nickFd);

    // ----- 游客权限：nickname 公开读，email 拒绝，游客不能 continue
    const guest = await guestToken(alice);
    const guestCredential: Credential = { uid: '', token: guest };
    const guestNick = await open(
      alice,
      'g-nick',
      `/account/${aliceUid}/nickname`,
      { read: true, write: false },
      guestCredential,
    );
    await closeFd(alice, 'g-nick-close', guestNick);

    const email = await call(
      alice,
      'g-email',
      {
        name: 'open',
        args: [
          target(`/account/${aliceUid}/email`),
          { read: true, write: false },
        ],
      },
      guestCredential,
    );
    assert.equal(email.ok, false);
    assert.equal(email.error, 'permission denied');

    assert.equal(await continueSession(alice, guest), undefined);

    // ----- alice 重新 login：目标 uid 来自 credential，write 只传 password
    const loginToken = await guestToken(alice);
    const loggedIn = await login(alice, loginToken, aliceUid, 'secret');
    assert.equal(loggedIn.ok, true);
    const loginSession = await continueSession(alice, loginToken, aliceUid);
    assert.ok(loginSession);
    if (loginSession) assert.equal(loginSession['uid'], aliceUid);

    // ----- bob：register → continue → logout 精确吊销
    const bob = await connect();
    const bobToken = await guestToken(bob);
    await register(bob, bobToken, 'secret');
    const bobSession = await continueSession(bob, bobToken);
    assert.ok(bobSession);
    if (!bobSession) return;
    const bobUid = bobSession['uid'] as string;

    const bobNick = await open(bob, 'b-nick', `/account/${bobUid}/nickname`, {
      read: true,
      write: true,
    });
    await call(bob, 'b-write', {
      name: 'write',
      args: [bobNick, Bytes.from('Bob'), { append: false }],
    });
    await closeFd(bob, 'b-close', bobNick);

    const revoked = await logout(bob, bobUid, bobToken);
    assert.equal(revoked.ok, true);

    assert.equal(await continueSession(bob, bobToken, bobUid), undefined);

    // ----- 密码错误：token 保持游客，后续不能 continue
    const wrongToken = await guestToken(alice);
    const wrong = await login(alice, wrongToken, aliceUid, 'wrong');
    assert.equal(wrong.ok, false);
    assert.equal(await continueSession(alice, wrongToken), undefined);
  },
);

test(
  'gateway：游客断连会自动 logout 删除 token',
  { timeout: 60000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-gateway-'));
    const socketPath = path.join(dir, 'kernel.sock');
    const dbPath = path.join(dir, 'accounts.db');

    const kernel = await startKernel(repoRoot, socketPath, dbPath);
    const gateway = await startGateway(socketPath);
    const sockets: FrameSocket[] = [];

    t.after(() => {
      for (const socket of sockets) socket.close();
      gateway.stop();
      kernel.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const connect = async (): Promise<FrameSocket> => {
      const socket = await FrameSocket.connectTcp(gateway.port);
      sockets.push(socket);
      return socket;
    };

    const visitor = await connect();
    const token = await guestToken(visitor);
    visitor.close();

    // 等 gateway 的断连清理跑完
    await new Promise((resolve) => setTimeout(resolve, 200));

    const probe = await connect();
    const opened = await call(
      probe,
      'probe-open',
      {
        name: 'open',
        args: [target('/account'), { read: true, write: false }],
      },
      { uid: '', token },
    );
    // token 已被删，身份无效
    assert.equal(opened.ok, false);
    assert.equal(opened.error, 'permission denied');
  },
);

test(
  'gateway：/account/verify 校验身份并禁止客户端使用 uid=0',
  { timeout: 60000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-gateway-'));
    const socketPath = path.join(dir, 'kernel.sock');
    const dbPath = path.join(dir, 'accounts.db');

    const kernel = await startKernel(repoRoot, socketPath, dbPath);
    const gateway = await startGateway(socketPath);
    const sockets: FrameSocket[] = [];

    t.after(() => {
      for (const socket of sockets) socket.close();
      gateway.stop();
      kernel.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const socket = await FrameSocket.connectTcp(gateway.port);
    sockets.push(socket);
    const token = await guestToken(socket);

    const invalid = await call(
      socket,
      'invalid-open',
      {
        name: 'open',
        args: [target('/account'), { read: true, write: false }],
      },
      { uid: '', token: 'not-a-token' },
    );
    assert.equal(invalid.ok, false);
    assert.equal(invalid.error, 'permission denied');

    const uidZero = await call(
      socket,
      'zero-open',
      {
        name: 'open',
        args: [target('/account'), { read: true, write: false }],
      },
      { uid: '0', token: '' },
    );
    assert.equal(uidZero.ok, false);
    assert.equal(uidZero.error, 'invalid argument');

    const verifyPath = await call(
      socket,
      'verify-open',
      {
        name: 'open',
        args: [target('/account/verify'), { read: false, write: true }],
      },
      { uid: '', token },
    );
    assert.equal(verifyPath.ok, false);
    assert.equal(verifyPath.error, 'invalid argument');

    const zeroPath = await call(
      socket,
      'zero-path',
      {
        name: 'open',
        args: [target('/account/0'), { read: true, write: false }],
      },
      { uid: '', token },
    );
    assert.equal(zeroPath.ok, false);
    assert.equal(zeroPath.error, 'invalid argument');

    const guestRoot = await call(
      socket,
      'guest-root',
      {
        name: 'open',
        args: [target('/account'), { read: true, write: false }],
      },
      { uid: '', token },
    );
    assert.equal(guestRoot.ok, true);
  },
);
