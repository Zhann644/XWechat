import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { decodeText, encodeText, target } from '../client/protocol';
import { startStack, startStaticServer, waitFor } from './helpers';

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

  static async connect(url: string): Promise<RawSocket> {
    const socket = new WebSocket(url);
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

test(
  '浏览器/Node WebSocket 直连 gateway，静态服务只提供配置',
  { timeout: 60000 },
  async (t) => {
    const stack = await startStack();
    const gatewayUrl = `ws://127.0.0.1:${stack.gatewayPort}/ws`;
    const staticServer = await startStaticServer(gatewayUrl);
    t.after(async () => {
      await staticServer.close();
      await stack.stop();
    });

    const config = await fetch(
      `http://127.0.0.1:${staticServer.port}/api/config`,
    );
    assert.equal(config.status, 200);
    const value = (await config.json()) as { gatewayUrl?: string };
    assert.equal(value.gatewayUrl, gatewayUrl);

    const socket = await RawSocket.connect(gatewayUrl);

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
        encodeText('direct-websocket-password'),
        { append: false },
      ],
    });
    assert.equal(written.ok, true);

    const continued = await call(
      socket,
      'open-continue',
      {
        name: 'open',
        args: [target('/account/continue'), { read: true, write: true }],
      },
      { uid: '', token },
    );
    assert.equal(continued.ok, true);
    if (!continued.ok) return;
    const renewed = await call(socket, 'write-continue', {
      name: 'write',
      args: [continued.value, encodeText(''), { append: false }],
    });
    assert.equal(renewed.ok, true);
    await call(socket, 'close-continue', {
      name: 'close',
      args: [continued.value],
    });

    const uidFd = await call(
      socket,
      'open-continue-uid',
      {
        name: 'open',
        args: [target('/account/continue/uid'), { read: true, write: false }],
      },
      { uid: '', token },
    );
    assert.equal(uidFd.ok, true);
    if (!uidFd.ok) return;
    const uidRead = await call(socket, 'read-continue-uid', {
      name: 'read',
      args: [uidFd.value, { offset: 0, limit: 1 << 20 }],
    });
    assert.equal(uidRead.ok, true);
    if (!uidRead.ok) return;
    assert.notEqual(decodeText(uidRead.value), '');
    await call(socket, 'close-continue-uid', {
      name: 'close',
      args: [uidFd.value],
    });

    socket.send({ kind: 'not-a-call' });
    const errorFrame = (await socket.next()) as Frame | undefined;
    assert.equal(errorFrame?.kind, 'error');
    await waitFor(() => socket.isClosed(), 'gateway close after invalid frame');
    socket.close();

    assert.equal(
      stack.logs.join('\n').includes(token),
      false,
      'gateway logs must not contain the token',
    );

    // Gateway 允许回环地址跨端口 Origin（静态页 3082 → gateway 3081）。
    const crossPort = await rawUpgradeStatus(
      stack.gatewayPort,
      `http://127.0.0.1:${staticServer.port}`,
    );
    assert.equal(crossPort, 101);

    // 非回环且 host 不一致的 Origin 仍拒绝。
    const evil = await rawUpgradeStatus(
      stack.gatewayPort,
      'http://evil.example',
    );
    assert.equal(evil, 403);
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
        Host: `127.0.0.1:${port}`,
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
