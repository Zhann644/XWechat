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
 * 验证 token 节点、register/login 转正、continue 回显、游客权限。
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
  who: { uid: string; token: string } = empty,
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

async function guestToken(socket: FrameSocket): Promise<string> {
  const fd = await open(socket, 't-open', '/account/token', {
    read: true,
    write: false,
  });
  const read = await call(socket, 't-read', {
    name: 'read',
    args: [fd, { offset: 0, limit: 1024 }],
  });
  await closeFd(socket, 't-close', fd);
  assert.equal(read.ok, true);
  const data = Bytes2JSON<{ token: string }>(read.value as Uint8Array);
  assert.ok(data);
  return data.token;
}

test('kernel：token → register 转正 → continue → 游客权限', { timeout: 30000 }, async (t) => {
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

  // register 写 uid + password，临时 token 转正
  const regFd = await open(socket, 'r-open', '/account/register', {
    read: false,
    write: true,
  }, guest(token));
  const registered = await call(socket, 'r-write', {
    name: 'write',
    args: [
      regFd,
      JSON2Bytes({ uid: 'alice', password: 'secret' }),
      { append: false },
    ],
  });
  assert.equal(registered.ok, true);
  await closeFd(socket, 'r-close', regFd);

  // continue read 回显已登录会话
  const contFd = await open(socket, 'c-open', '/account/continue', {
    read: true,
    write: false,
  }, { uid: 'alice', token });
  const resumed = await call(socket, 'c-read', {
    name: 'read',
    args: [contFd, { offset: 0, limit: 1024 }],
  });
  assert.equal(resumed.ok, true);
  const session = Bytes2JSON<{
    uid: string;
    token: string;
    guest: boolean;
  }>(resumed.value as Uint8Array);
  assert.ok(session);
  assert.equal(session.uid, 'alice');
  assert.equal(session.token, token);
  assert.equal(session.guest, false);
  await closeFd(socket, 'c-close', contFd);

  // 账号目录已存在
  const stat = await call(socket, 's', {
    name: 'getattr',
    args: [{ uid: 'alice', token }, target('/account/alice')],
  });
  assert.equal(stat.ok, true);
  const info = stat.value as { type: string };
  assert.equal(info.type, 'd');

  // mkdir 已禁用
  const mkdir = await call(socket, 'm', {
    name: 'mkdir',
    args: [{ uid: 'alice', token }, target('/account/nope')],
  });
  assert.equal(mkdir.ok, false);
  assert.equal(mkdir.error, 'permission denied');

  // 根目录能看到 alice，看不到 account 0
  const rootFd = await open(socket, 'root-open', '/account', {
    read: true,
    write: false,
  }, { uid: 'alice', token });
  const listed = await call(socket, 'root-readdir', {
    name: 'readdir',
    args: [rootFd],
  });
  assert.equal(listed.ok, true);
  const names = listed.value as string[];
  assert.ok(names.includes('alice'));
  assert.equal(names.includes('0'), false);
  await closeFd(socket, 'root-close', rootFd);

  // 游客 token 能读公开字段，不能读私密字段
  const guestTokenValue = await guestToken(socket);
  const board = await open(socket, 'g-board', '/account/alice/board', {
    read: true,
    write: false,
  }, guest(guestTokenValue));
  await closeFd(socket, 'g-board-close', board);

  const email = await call(socket, 'g-email', {
    name: 'open',
    args: [
      guest(guestTokenValue),
      target('/account/alice/selfspace/email'),
      { read: true, write: false },
    ],
  });
  assert.equal(email.ok, false);
  assert.equal(email.error, 'permission denied');
});
