import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bytes, StoreFd, WatchEvent } from '@kernel';
import { FrameSocket } from '@helpers/frames';
import { startKernel } from '@helpers/kernel';
import { waitFor } from '@helpers/time';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

type Inner = { ok: boolean; value?: unknown; error?: string };
type Frame = {
  kind: string;
  id?: string;
  watch?: StoreFd;
  event?: WatchEvent;
  result?: { ok: boolean; value?: Inner; error?: string };
};

const target = (value: string) => ({ absolute: value, relative: value });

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
  child.stdout.on('data', (chunk: string) => (output += chunk));
  child.stderr.on('data', (chunk: string) => (output += chunk));
  await waitFor(
    () => /gateway listening on 127\.0\.0\.1:\d+/.test(output),
    'gateway listening',
  );
  const match = /gateway listening on 127\.0\.0\.1:(\d+)/.exec(output);
  assert.ok(match);
  return { port: Number(match[1]), stop: () => child.kill('SIGKILL') };
}

async function call(
  socket: FrameSocket,
  id: string,
  request: unknown,
  events: Frame[] = [],
): Promise<Inner> {
  socket.send({ kind: 'call', id, request });
  for (;;) {
    const reply = (await socket.read()) as Frame;
    if (reply.kind === 'event') {
      events.push(reply);
      continue;
    }
    assert.equal(reply.kind, 'return');
    assert.equal(reply.id, id);
    assert.ok(reply.result);
    return reply.result.value ?? { ok: false, error: 'missing result' };
  }
}

async function readText(socket: FrameSocket, fd: string): Promise<string> {
  const result = await call(socket, `read-${fd}`, {
    name: 'read',
    args: [fd, { offset: 0, limit: 1 << 20 }],
  });
  assert.ok(result.ok);
  return new TextDecoder().decode(result.value as Uint8Array);
}

test('gateway watch：消息变更主动推 event', { timeout: 60000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-watch-'));
  const socketPath = path.join(dir, 'kernel.sock');
  const dbPath = path.join(dir, 'accounts.db');
  const kernel = await startKernel(repoRoot, socketPath, dbPath);
  const gateway = await startGateway(socketPath);
  let socket: FrameSocket | undefined;

  t.after(() => {
    socket?.close();
    socket = undefined;
    gateway.stop();
    kernel.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  socket = await FrameSocket.connectWebSocket(gateway.port);

  const tokenOpen = await call(socket, 'token-open', {
    name: 'open',
    args: [target('/account/token'), { read: true, write: false }],
  });
  assert.ok(tokenOpen.ok);
  if (!tokenOpen.ok) return;
  await call(socket, 'token-read', {
    name: 'read',
    args: [tokenOpen.value as string, { offset: 0, limit: 1 << 20 }],
  });
  await call(socket, 'token-close', {
    name: 'close',
    args: [tokenOpen.value as string],
  });

  const register = await call(socket, 'register-open', {
    name: 'open',
    args: [target('/account/register'), { read: false, write: true }],
  });
  assert.ok(register.ok);
  if (!register.ok) return;
  await call(socket, 'register-write', {
    name: 'write',
    args: [register.value as string, Bytes.from('secret'), { append: false }],
  });
  await call(socket, 'register-close', {
    name: 'close',
    args: [register.value as string],
  });

  const continued = await call(socket, 'continue-open', {
    name: 'open',
    args: [target('/account/continue'), { read: true, write: true }],
  });
  assert.ok(continued.ok);
  if (!continued.ok) return;
  await call(socket, 'continue-write', {
    name: 'write',
    args: [continued.value as string, Bytes.empty, { append: false }],
  });
  await call(socket, 'continue-close', {
    name: 'close',
    args: [continued.value as string],
  });

  const uidOpen = await call(socket, 'continue-uid-open', {
    name: 'open',
    args: [target('/account/continue/uid'), { read: true, write: false }],
  });
  assert.ok(uidOpen.ok);
  if (!uidOpen.ok) return;
  await readText(socket, uidOpen.value as string);
  await call(socket, 'continue-uid-close', {
    name: 'close',
    args: [uidOpen.value as string],
  });

  const created = await call(socket, 'group-create', {
    name: 'open',
    args: [target('/group/create'), { read: true, write: false }],
  });
  assert.ok(created.ok, JSON.stringify(created));
  if (!created.ok) return;
  const gid = await readText(socket, created.value as string);
  await call(socket, 'group-close', {
    name: 'close',
    args: [created.value as string],
  });

  const watched = await call(socket, 'watch-open', {
    name: 'watch',
    args: [target(`/group/${gid}/messages`), { recursive: false }],
  });
  assert.ok(watched.ok);
  if (!watched.ok) return;

  const send = await call(socket, 'message-open', {
    name: 'open',
    args: [target(`/group/${gid}/messages`), { read: false, write: true }],
  });
  assert.ok(send.ok);
  if (!send.ok) return;
  const events: Frame[] = [];
  await call(
    socket,
    'message-write',
    {
      name: 'write',
      args: [send.value as string, Bytes.from('hello'), { append: false }],
    },
    events,
  );

  const eventFrame = events.shift() ?? ((await socket.read()) as Frame);
  assert.equal(eventFrame.kind, 'event');
  assert.equal(eventFrame.watch, watched.value);
  assert.ok(eventFrame.event);
  if (eventFrame.event) {
    assert.equal(eventFrame.event.kind, 'created');
    assert.equal(
      eventFrame.event.path.startsWith(`/group/${gid}/messages/`),
      true,
    );
  }

  await call(socket, 'message-close', {
    name: 'close',
    args: [send.value as string],
  });
  await call(socket, 'watch-close', {
    name: 'close',
    args: [watched.value as string],
  });
});
