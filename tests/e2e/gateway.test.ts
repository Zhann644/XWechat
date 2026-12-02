import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bytes } from '@kernel';
import { FrameSocket } from '../helpers/frames';
import { startKernel } from '../helpers/kernel';
import { waitFor } from '../helpers/time';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

type CallValue = { ok: boolean; value?: unknown; error?: string };
type Envelope = { ok: boolean; value?: CallValue; error?: string };
type ReturnFrame = { kind: string; id?: string; result?: Envelope };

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

test('gateway：握手一次，后续调用由连接身份补齐', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-gateway-'));
  const socketPath = path.join(dir, 'kernel.sock');

  const kernel = await startKernel(repoRoot, socketPath);
  const gateway = await startGateway(socketPath);
  const sockets: FrameSocket[] = [];

  t.after(() => {
    for (const socket of sockets) socket.close();
    gateway.stop();
    kernel.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const open = async (): Promise<FrameSocket> => {
    const socket = await FrameSocket.connectTcp(gateway.port);
    sockets.push(socket);
    return socket;
  };

  await t.test('alice 握手后不带身份也能读写', async () => {
    const alice = await open();
    alice.send({ kind: 'hello', uid: 'alice', token: 'ignored' });
    assert.deepEqual(await alice.read(), { kind: 'welcome' });

    alice.send({
      kind: 'call',
      id: '1',
      request: { name: 'mkdir', args: [target('/account/alice')] },
    });
    let frame = (await alice.read()) as ReturnFrame;
    assert.equal(frame.kind, 'return');
    assert.equal(frame.result?.value?.ok, true);

    alice.send({
      kind: 'call',
      id: '2',
      request: {
        name: 'open',
        args: [
          target('/account/alice/nickname'),
          { read: true, write: true },
        ],
      },
    });
    frame = (await alice.read()) as ReturnFrame;
    const fd = frame.result?.value?.value as string;
    assert.equal(typeof fd, 'string');

    alice.send({
      kind: 'call',
      id: '3',
      request: {
        name: 'write',
        args: [fd, Bytes.from('Alice'), { append: false }],
      },
    });
    frame = (await alice.read()) as ReturnFrame;
    assert.equal(frame.result?.value?.ok, true);

    alice.send({
      kind: 'call',
      id: '4',
      request: {
        name: 'read',
        args: [fd, { offset: 0, limit: 64 }],
      },
    });
    frame = (await alice.read()) as ReturnFrame;
    const bytes = frame.result?.value?.value as Uint8Array;
    assert.equal(Buffer.from(bytes).toString('utf8'), 'Alice');
  });

  await t.test('bob 的身份会被正确带入权限判断', async () => {
    const bob = await open();
    bob.send({ kind: 'hello', uid: 'bob', token: 'ignored' });
    assert.deepEqual(await bob.read(), { kind: 'welcome' });

    bob.send({
      kind: 'call',
      id: '5',
      request: {
        name: 'open',
        args: [
          target('/account/alice/selfspace/email'),
          { read: true, write: false },
        ],
      },
    });
    const frame = (await bob.read()) as ReturnFrame;
    assert.equal(frame.result?.value?.ok, false);
    assert.equal(frame.result?.value?.error, 'permission denied');
  });

  await t.test('握手前发 call 会被拒绝并断开', async () => {
    const early = await open();
    early.send({
      kind: 'call',
      id: '9',
      request: { name: 'getattr', args: [target('/')] },
    });

    const frame = (await early.read()) as { kind: string; error?: string };
    assert.equal(frame.kind, 'error');
    assert.equal(frame.error, 'handshake required');
    assert.equal(await early.read(), undefined);
  });
});
