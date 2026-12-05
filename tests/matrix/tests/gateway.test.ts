import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bytes2JSON, JSON2Bytes } from '@kernel';
import { FrameSocket } from '../../helpers/frames';
import { startKernel } from '../../helpers/kernel';
import { waitFor } from '../../helpers/time';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

type Inner = { ok: boolean; value?: unknown; error?: string };
type Frame = {
  kind: string;
  id?: string;
  error?: string;
  result?: { ok: boolean; value?: Inner; error?: string };
};

const target = (value: string) => ({ absolute: value, relative: value });

async function call(
  socket: FrameSocket,
  id: string,
  request: unknown,
  credential?: { uid: string; token: string },
): Promise<Inner> {
  const frame: Record<string, unknown> = { kind: 'call', id, request };
  if (credential !== undefined) frame['credential'] = credential;
  socket.send(frame);
  const reply = (await socket.read()) as Frame;
  assert.equal(reply.kind, 'return');
  assert.equal(reply.id, id);
  assert.ok(reply.result);
  return reply.result.value ?? { ok: false, error: 'missing result' };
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

test('gateway：verify 拦截与群路径校验', { timeout: 60000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-matrix-gw-'));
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

  const tokenOpen = await call(socket, 'token-open', {
    name: 'open',
    args: [target('/account/token'), { read: true, write: false }],
  });
  assert.equal(tokenOpen.ok, true);
  if (!tokenOpen.ok) return;
  const tokenRead = await call(socket, 'token-read', {
    name: 'read',
    args: [tokenOpen.value as string, { offset: 0, limit: 1 << 20 }],
  });
  assert.equal(tokenRead.ok, true);
  if (!tokenRead.ok) return;
  const tokenData = Bytes2JSON<{ token: string }>(
    tokenRead.value as Uint8Array,
  );
  assert.ok(tokenData);
  if (!tokenData) return;
  await call(socket, 'token-close', {
    name: 'close',
    args: [tokenOpen.value as string],
  });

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
    { uid: '', token: tokenData.token },
  );
  assert.equal(verifyPath.ok, false);
  assert.equal(verifyPath.error, 'invalid argument');

  const registerToken = await call(socket, 'reg-open', {
    name: 'open',
    args: [target('/account/register'), { read: false, write: true }],
  });
  assert.equal(registerToken.ok, true);
  if (!registerToken.ok) return;
  const registered = await call(socket, 'reg-write', {
    name: 'write',
    args: [
      registerToken.value as string,
      JSON2Bytes({ password: 'secret' }),
      { append: false },
    ],
  });
  assert.equal(registered.ok, true);
  await call(socket, 'reg-close', {
    name: 'close',
    args: [registerToken.value as string],
  });

  const continued = await call(socket, 'continue-open', {
    name: 'open',
    args: [target('/account/continue'), { read: true, write: false }],
  });
  assert.equal(continued.ok, true);
  if (!continued.ok) return;
  const session = await call(socket, 'continue-read', {
    name: 'read',
    args: [continued.value as string, { offset: 0, limit: 1 << 20 }],
  });
  assert.equal(session.ok, true);
  if (!session.ok) return;
  const sessionData = Bytes2JSON<{ uid: string; token: string }>(
    session.value as Uint8Array,
  );
  assert.ok(sessionData);
  if (!sessionData) return;
  await call(socket, 'continue-close', {
    name: 'close',
    args: [continued.value as string],
  });

  const created = await call(socket, 'group-create-open', {
    name: 'open',
    args: [target('/group/create'), { read: true, write: false }],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const createdRead = await call(socket, 'group-create-read', {
    name: 'read',
    args: [created.value as string, { offset: 0, limit: 1 << 20 }],
  });
  assert.equal(createdRead.ok, true);
  if (!createdRead.ok) return;
  const group = Bytes2JSON<{ gid: string }>(createdRead.value as Uint8Array);
  assert.ok(group);
  assert.ok(group.gid.length > 0);
  await call(socket, 'group-create-close', {
    name: 'close',
    args: [created.value as string],
  });
});
