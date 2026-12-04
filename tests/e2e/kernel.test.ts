import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bytes2JSON, JSON2Bytes } from '@kernel';
import { FrameSocket } from '../helpers/frames';
import { startKernel } from '../helpers/kernel';

/**
 * 端到端：真的起 dist/kernel.js，走 unix socket。
 * 验证 token、register 生成 uid、login、continue、游客权限。
 */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

type Inner = { ok: boolean; value?: unknown; error?: string };
type Frame = {
  kind: string;
  id?: string;
  result?: { ok: boolean; value?: Inner; error?: string };
};

type Credential = { uid: string; token: string };

const target = (value: string) => ({ absolute: value, relative: value });
const empty = { uid: '', token: '' };
const guest = (token: string) => ({ uid: '', token });

async function call(
  socket: FrameSocket,
  id: string,
  request: unknown,
): Promise<Inner> {
  socket.send({ kind: 'call', id, request });
  const frame = (await socket.read()) as Frame;
  assert.equal(frame.kind, 'return');
  assert.equal(frame.id, id);
  const result = frame.result;
  assert.ok(result);
  return result.value ?? { ok: false, error: 'missing result' };
}

async function open(
  socket: FrameSocket,
  id: string,
  path: string,
  options: { read: boolean; write: boolean },
  who: Credential = empty,
): Promise<string> {
  const result = await call(socket, id, {
    name: 'open',
    args: [who, target(path), options],
  });
  assert.equal(result.ok, true);
  return result.value as string;
}

async function closeFd(
  socket: FrameSocket,
  id: string,
  fd: string,
): Promise<void> {
  await call(socket, id, { name: 'close', args: [fd] });
}

async function readJson(
  socket: FrameSocket,
  id: string,
  fd: string,
): Promise<Record<string, unknown>> {
  const read = await call(socket, id, {
    name: 'read',
    args: [fd, { offset: 0, limit: 1 << 20 }],
  });
  assert.equal(read.ok, true);
  const data = Bytes2JSON<Record<string, unknown>>(read.value as Uint8Array);
  assert.ok(data);
  return data;
}

async function guestToken(socket: FrameSocket): Promise<string> {
  const fd = await open(socket, 't-open', '/account/token', {
    read: true,
    write: false,
  });
  const data = await readJson(socket, 't-read', fd);
  await closeFd(socket, 't-close', fd);
  const token = data['token'];
  assert.equal(typeof token, 'string');
  return token as string;
}

async function continueSession(
  socket: FrameSocket,
  token: string,
  uid = '',
): Promise<Record<string, unknown> | undefined> {
  const opened = await call(socket, 'c-open', {
    name: 'open',
    args: [
      { uid, token },
      target('/account/continue'),
      { read: true, write: false },
    ],
  });
  if (!opened.ok) return undefined;

  const data = await readJson(socket, 'c-read', opened.value as string);
  await closeFd(socket, 'c-close', opened.value as string);
  return data;
}

test(
  'kernel：token → register 生成 uid → login → 游客权限',
  { timeout: 30000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-kernel-'));
    const socketPath = path.join(dir, 'kernel.sock');
    const dbPath = path.join(dir, 'accounts.db');

    const kernel = await startKernel(repoRoot, socketPath, dbPath);
    const socket = await FrameSocket.connectUnix(socketPath);

    t.after(() => {
      socket.close();
      kernel.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const token = await guestToken(socket);
    assert.ok(token.length > 0);

    // register 只写 password，uid 由 store 生成
    const regFd = await open(
      socket,
      'r-open',
      '/account/register',
      { read: false, write: true },
      guest(token),
    );
    const registered = await call(socket, 'r-write', {
      name: 'write',
      args: [regFd, JSON2Bytes({ password: 'secret' }), { append: false }],
    });
    assert.equal(registered.ok, true);
    await closeFd(socket, 'r-close', regFd);

    // continue 用 uid='' 反查生成的 uid
    const session = await continueSession(socket, token);
    assert.ok(session);
    if (!session) return;
    const uid = session['uid'];
    assert.equal(typeof uid, 'string');
    assert.ok((uid as string).length > 0);
    assert.equal(session['token'], token);

    // 账号目录已存在
    const stat = await call(socket, 's', {
      name: 'getattr',
      args: [{ uid, token }, target(`/account/${uid}`)],
    });
    assert.equal(stat.ok, true);
    const info = stat.value as { type: string };
    assert.equal(info.type, 'd');

    // mkdir 已禁用
    const mkdir = await call(socket, 'm', {
      name: 'mkdir',
      args: [{ uid, token }, target('/account/nope')],
    });
    assert.equal(mkdir.ok, false);
    assert.equal(mkdir.error, 'permission denied');

    // 根目录能看到生成的 uid
    const rootFd = await open(
      socket,
      'root-open',
      '/account',
      {
        read: true,
        write: false,
      },
      { uid: uid as string, token },
    );
    const listed = await call(socket, 'root-readdir', {
      name: 'readdir',
      args: [rootFd, { offset: 0, limit: Number.MAX_SAFE_INTEGER }],
    });
    assert.equal(listed.ok, true);
    const names = listed.value as string[];
    assert.ok(names.includes(uid as string));
    assert.equal(names.includes(''), false);
    await closeFd(socket, 'root-close', rootFd);

    // 游客 token 能读 nickname，不能读 email，也不能 continue
    const guestTokenValue = await guestToken(socket);
    const guestNick = await open(
      socket,
      'g-nick',
      `/account/${uid}/nickname`,
      { read: true, write: false },
      guest(guestTokenValue),
    );
    await closeFd(socket, 'g-nick-close', guestNick);

    const email = await call(socket, 'g-email', {
      name: 'open',
      args: [
        guest(guestTokenValue),
        target(`/account/${uid}/email`),
        { read: true, write: false },
      ],
    });
    assert.equal(email.ok, false);
    assert.equal(email.error, 'permission denied');

    assert.equal(await continueSession(socket, guestTokenValue), undefined);

    // login：目标 uid 来自 Credential，write 只传 password
    const loginToken = await guestToken(socket);
    const loginFd = await open(
      socket,
      'l-open',
      '/account/login',
      { read: false, write: true },
      { uid: uid as string, token: loginToken },
    );
    const loggedIn = await call(socket, 'l-write', {
      name: 'write',
      args: [loginFd, JSON2Bytes({ password: 'secret' }), { append: false }],
    });
    assert.equal(loggedIn.ok, true);
    await closeFd(socket, 'l-close', loginFd);

    const loginSession = await continueSession(
      socket,
      loginToken,
      uid as string,
    );
    assert.ok(loginSession);
    if (loginSession) assert.equal(loginSession['uid'], uid);
  },
);
