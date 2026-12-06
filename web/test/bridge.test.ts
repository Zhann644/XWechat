import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { decodeText, encodeText, target } from '../client/protocol';
import { startStack, waitFor } from './helpers';

type Inner =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

type Frame = {
  readonly kind?: string;
  readonly id?: string;
  readonly error?: string;
  readonly result?:
    | { readonly ok: true; readonly value: Inner }
    | { readonly ok: false; readonly error: string };
};

class RawSocket {
  private readonly socket: WebSocket;
  private readonly queue: unknown[] = [];
  private wake: ((value: unknown) => void) | undefined;
  private closed = false;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      try {
        this.queue.push(JSON.parse(event.data));
      } catch {
        this.queue.push({ kind: 'invalid-json' });
      }
      this.resume();
    });
    socket.addEventListener('close', () => {
      this.closed = true;
      this.resume();
    });
    socket.addEventListener('error', () => {
      this.closed = true;
      this.resume();
    });
  }

  static async connect(port: number): Promise<RawSocket> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => resolve(), { once: true });
      socket.addEventListener('close', () => resolve(), { once: true });
    });
    assert.equal(socket.readyState, 1, 'websocket should be open');
    return new RawSocket(socket);
  }

  send(frame: unknown): void {
    this.socket.send(JSON.stringify(frame));
  }

  async next(): Promise<unknown> {
    if (this.queue.length > 0) return this.queue.shift();
    if (this.closed) return undefined;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = undefined;
        resolve(undefined);
      }, 5000);
      this.wake = (value) => {
        clearTimeout(timer);
        resolve(value);
      };
    });
  }

  isClosed(): boolean {
    return this.closed;
  }

  close(): void {
    this.socket.close();
  }

  private resume(): void {
    const wake = this.wake;
    this.wake = undefined;
    if (wake === undefined) return;
    if (this.queue.length > 0) wake(this.queue.shift());
    else wake(undefined);
  }
}

async function call(
  socket: RawSocket,
  id: string,
  request: unknown,
  credential?: { uid: string; token: string },
): Promise<Inner> {
  const frame: Record<string, unknown> = { kind: 'call', id, request };
  if (credential !== undefined) frame['credential'] = credential;
  socket.send(frame);

  const reply = (await socket.next()) as Frame | undefined;
  assert.ok(reply, `expected reply for ${id}`);
  assert.equal(reply.kind, 'return');
  assert.equal(reply.id, id);
  assert.ok(reply.result);
  if (!reply.result.ok) return { ok: false, error: reply.result.error };
  return reply.result.value;
}

test('bridge：静态资源、健康检查与 404', { timeout: 60000 }, async (t) => {
  const stack = await startStack();
  t.after(async () => {
    await stack.stop();
  });

  const index = await fetch(`http://127.0.0.1:${stack.bridgePort}/`);
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('x-content-type-options'), 'nosniff');
  const html = await index.text();
  assert.match(html, /xwechat/);
  assert.match(html, /\/client\/main\.js/);
  assert.match(html, /data-panel="messages"/);

  const style = await fetch(`http://127.0.0.1:${stack.bridgePort}/style.css`);
  assert.equal(style.status, 200);
  assert.match(style.headers.get('content-type') ?? '', /text\/css/);

  const script = await fetch(
    `http://127.0.0.1:${stack.bridgePort}/client/main.js`,
  );
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type') ?? '', /javascript/);

  const health = await fetch(`http://127.0.0.1:${stack.bridgePort}/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, bridge: 'xwechat-web' });

  const missing = await fetch(
    `http://127.0.0.1:${stack.bridgePort}/no-such-file`,
  );
  assert.equal(missing.status, 404);
});

test(
  'bridge：WebSocket 转发 call，拒绝非法帧与跨站 Origin',
  { timeout: 60000 },
  async (t) => {
    const stack = await startStack();
    t.after(async () => {
      await stack.stop();
    });

    const socket = await RawSocket.connect(stack.bridgePort);

    const fd = await call(socket, 'open-token', {
      name: 'open',
      args: [target('/account/token'), { read: true, write: false }],
    });
    assert.equal(fd.ok, true);
    if (!fd.ok) return;

    const read = await call(socket, 'read-token', {
      name: 'read',
      args: [fd.value, { offset: 0, limit: 1 << 20 }],
    });
    assert.equal(read.ok, true);
    if (!read.ok) return;
    const token = decodeText(read.value);
    assert.ok(token);
    assert.notEqual(token, '');

    const closed = await call(socket, 'close-token', {
      name: 'close',
      args: [fd.value],
    });
    assert.equal(closed.ok, true);
    assert.equal(
      stack.logs.some((line) => token !== undefined && line.includes(token)),
      false,
      'bridge log must not contain the token',
    );

    // register 需要游客凭据；这里顺便验证 credential 透传。
    const register = await call(
      socket,
      'open-register',
      {
        name: 'open',
        args: [target('/account/register'), { read: false, write: true }],
      },
      { uid: '', token },
    );
    assert.equal(register.ok, true);
    if (!register.ok) return;

    const written = await call(socket, 'write-register', {
      name: 'write',
      args: [
        register.value,
        encodeText('bridge-test-password'),
        { append: false },
      ],
    });
    assert.equal(written.ok, true);

    const gate = await call(socket, 'open-verify', {
      name: 'open',
      args: [target('/account/verify'), { read: false, write: true }],
    });
    assert.equal(gate.ok, false);
    assert.equal(!gate.ok ? gate.error : '', 'invalid argument');

    // 非法帧应被 bridge 直接关闭。
    socket.send({ kind: 'not-a-call' });
    await waitFor(() => socket.isClosed(), 'bridge close after invalid frame');
    socket.close();

    // 跨站 Origin 在握手阶段被 403。
    const status = await rawUpgradeStatus(
      stack.bridgePort,
      'http://evil.example',
    );
    assert.equal(status, 403);
  },
);

function rawUpgradeStatus(port: number, origin: string): Promise<number> {
  return new Promise((resolve) => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      path: '/ws',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        Origin: origin,
      },
    });
    request.on('upgrade', (_response, socket) => {
      socket.destroy();
      resolve(101);
    });
    request.on('response', (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on('error', () => resolve(0));
    request.end();
  });
}
