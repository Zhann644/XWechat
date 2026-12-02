import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 端到端：真的起 dist/kernel.js，真的走 unix socket，
 * 用 kernel 的 NDJSON 帧格式走 unix socket 发 store 调用。
 */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 外层是传输结果，内层是 store 的业务结果。 */
type CallValue = { ok: boolean; value?: unknown; error?: string };
type CallEnvelope = { ok: boolean; value?: CallValue; error?: string };
type ReturnFrame = { kind: string; id: string; result: CallEnvelope };

async function waitFor(check: () => boolean, label: string): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > 10000) assert.fail(`timeout waiting for ${label}`);
    await sleep(50);
  }
}

async function connect(socketPath: string): Promise<net.Socket> {
  const start = Date.now();
  for (;;) {
    const socket = await new Promise<net.Socket | undefined>((resolve) => {
      const candidate = net.createConnection(socketPath);
      candidate.once('connect', () => resolve(candidate));
      candidate.once('error', () => {
        candidate.destroy();
        resolve(undefined);
      });
    });
    if (socket !== undefined) return socket;
    if (Date.now() - start > 10000) assert.fail('cannot connect to kernel socket');
    await sleep(50);
  }
}

function call(
  socket: net.Socket,
  id: string,
  request: unknown,
): Promise<ReturnFrame> {
  return new Promise((resolve) => {
    const onData = (chunk: string) => {
      for (const line of chunk.split('\n')) {
        if (line.trim() === '') continue;
        const frame = JSON.parse(line) as ReturnFrame;
        if (frame.kind === 'return' && frame.id === id) {
          socket.off('data', onData);
          resolve(frame);
        }
      }
    };
    socket.on('data', onData);
    socket.write(`${JSON.stringify({ kind: 'call', id, request })}\n`);
  });
}

const encoded = (text: string) => ({
  data: Buffer.from(text).toString('base64'),
  __bytes: 'Bytes',
});
const target = (value: string) => ({ absolute: value, relative: value });

test('kernel 通过 unix socket 提供 store 调用', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-test-'));
  const socketPath = path.join(dir, 'kernel.sock');
  let output = '';

  const child = spawn(
    process.execPath,
    [
      '--experimental-vm-modules',
      '--no-warnings=ExperimentalWarning',
      'dist/kernel.js',
    ],
    {
      cwd: repoRoot,
      env: { ...process.env, XWECHAT_SOCKET: socketPath },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    output += chunk;
  });

  t.after(() => {
    child.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await waitFor(() => fs.existsSync(socketPath), 'kernel socket');
  child.stdin.write('mkst FsStore /\n');
  child.stdin.write('mkst AccountStore /account\n');
  await waitFor(
    () => output.includes('mounted AccountStore at /account'),
    'account store mounted',
  );

  const socket = await connect(socketPath);
  socket.setEncoding('utf8');
  t.after(() => socket.destroy());

  const mkdir = await call(socket, '1', {
    name: 'mkdir',
    args: [{ uid: 'alice' }, target('/account/alice')],
  });
  const mkdirValue = mkdir.result.value;
  assert.ok(mkdirValue);
  assert.equal(mkdirValue.ok, true);

  const opened = await call(socket, '2', {
    name: 'open',
    args: [
      { uid: 'alice' },
      target('/account/alice/nickname'),
      { read: true, write: true },
    ],
  });
  const openedValue = opened.result.value;
  assert.ok(openedValue);
  assert.equal(openedValue.ok, true);
  const fd = openedValue.value as string;

  const write = await call(socket, '3', {
    name: 'write',
    args: [fd, encoded('Alice'), { append: false }],
  });
  assert.equal(write.result.value?.ok, true);

  const read = await call(socket, '4', {
    name: 'read',
    args: [fd, { offset: 0, limit: 64 }],
  });
  const readValue = read.result.value;
  assert.ok(readValue);
  assert.equal(readValue.ok, true);
  const bytes = readValue.value as { data: string };
  assert.equal(Buffer.from(bytes.data, 'base64').toString('utf8'), 'Alice');

  const bobEmail = await call(socket, '5', {
    name: 'open',
    args: [
      { uid: 'bob' },
      target('/account/alice/selfspace/email'),
      { read: true, write: false },
    ],
  });
  const denied = bobEmail.result.value;
  assert.ok(denied);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'permission denied');

  const root = await call(socket, '6', {
    name: 'open',
    args: [{ uid: 'alice' }, target('/'), { read: true, write: false }],
  });
  const rootValue = root.result.value;
  assert.ok(rootValue);
  assert.equal(rootValue.ok, true);
  const rootFd = rootValue.value as string;

  const listed = await call(socket, '7', {
    name: 'readdir',
    args: [rootFd],
  });
  const names = listed.result.value;
  assert.ok(names);
  assert.equal(names.ok, true);
  assert.deepEqual(names.value, ['account']);
});
