import type { Socket } from 'node:net';
import type {
  Credential,
  KernelClient,
  StoreCallRequest,
  StoreCallResult,
  StoreFd,
} from '@kernel';
import {
  Bytes,
  Credential as credentialOf,
  Path,
  StoreOptions,
  StorePath,
  WriteOptions,
  fromWire,
  toWire,
} from '@kernel';
import { sessionOf, tokenOf } from './auth';
import type { ClientCallRequest, ClientFrame, ServerFrame } from './protocol';
import { withCredential } from './request';

/**
 * gateway 只做转发和缓存：
 * - 每条 call 帧可以带 Credential；没带就用缓存的身份，再没有就用空身份；
 * - 捕获 /account/token 的 read，记住游客 token；
 * - 捕获 /account/continue 的 read，缓存登录后的 uid + token；
 * - 游客断连且没有转正时，自动调用 /account/logout 删掉游客 token。
 */

const ANONYMOUS = credentialOf.create('');
const LOGOUT = StorePath.of(Path.from('/account/logout') ?? Path.root);

export async function serveConnection(
  socket: Socket,
  client: KernelClient,
): Promise<void> {
  socket.setEncoding('utf8');

  let identity: Credential | undefined;
  let guest: Credential | undefined;
  let promoted = false;

  const tokenFds = new Set<StoreFd>();
  const continueFds = new Set<StoreFd>();
  const promotionFds = new Set<StoreFd>();
  const logoutFds = new Set<StoreFd>();

  try {
    for await (const line of readLines(socket)) {
      if (line.trim() === '') continue;

      const frame = parseClientFrame(line);
      if (frame === undefined) {
        send(socket, { kind: 'error', error: 'invalid frame' });
        break;
      }

      const credential = frame.credential ?? identity ?? ANONYMOUS;
      const result = await client.invoke(
        withCredential(frame.request, credential),
      );

      if (frame.request.name === 'open') {
        rememberOpen(frame.request, result, {
          tokenFds,
          continueFds,
          promotionFds,
          logoutFds,
        });
      } else if (frame.request.name === 'read') {
        const fd = frame.request.args[0];
        if (tokenFds.has(fd)) {
          const token = readToken(result);
          if (token !== undefined) {
            guest = credentialOf.create('', token);
            identity = guest;
          }
        } else if (continueFds.has(fd)) {
          const session = readSession(result);
          if (session !== undefined) {
            identity = session;
            guest = undefined;
          }
        }
      } else if (frame.request.name === 'write') {
        const fd = frame.request.args[0];
        if (promotionFds.has(fd) && succeeded(result)) promoted = true;
        if (logoutFds.has(fd) && succeeded(result)) {
          identity = undefined;
          guest = undefined;
          promoted = false;
        }
      } else if (frame.request.name === 'close') {
        const fd = frame.request.args[0];
        tokenFds.delete(fd);
        continueFds.delete(fd);
        promotionFds.delete(fd);
        logoutFds.delete(fd);
      }

      send(socket, { kind: 'return', id: frame.id, result });
    }
  } finally {
    if (guest !== undefined && !promoted) {
      try {
        await revokeGuest(client, guest);
      } catch {
        /* 断连清理失败就算了 */
      }
    }
    socket.end();
  }
}

type FdSets = {
  readonly tokenFds: Set<StoreFd>;
  readonly continueFds: Set<StoreFd>;
  readonly promotionFds: Set<StoreFd>;
  readonly logoutFds: Set<StoreFd>;
};

function rememberOpen(
  request: ClientCallRequest,
  result: StoreCallResult,
  sets: FdSets,
): void {
  if (request.name !== 'open') return;
  const fd = openedFd(result);
  if (fd === undefined) return;

  const target = request.args[0].absolute.toString();
  if (target === '/account/token') sets.tokenFds.add(fd);
  else if (target === '/account/continue') sets.continueFds.add(fd);
  else if (target === '/account/register' || target === '/account/login')
    sets.promotionFds.add(fd);
  else if (target === '/account/logout') sets.logoutFds.add(fd);
}

function openedFd(result: StoreCallResult): StoreFd | undefined {
  if (!result.ok || !result.value.ok) return undefined;
  const value = result.value.value;
  return typeof value === 'string' ? value : undefined;
}

function succeeded(result: StoreCallResult): boolean {
  return result.ok && result.value.ok;
}

function readToken(result: StoreCallResult): string | undefined {
  return readBytes(result, tokenOf);
}

function readSession(result: StoreCallResult): Credential | undefined {
  return readBytes(result, sessionOf);
}

function readBytes<T>(
  result: StoreCallResult,
  parse: (value: Uint8Array) => T | undefined,
): T | undefined {
  if (!result.ok || !result.value.ok) return undefined;
  const value = result.value.value;
  if (!(value instanceof Uint8Array)) return undefined;
  return parse(value);
}

/** 游客断连：直接打开 /account/logout 写一下，再关掉。 */
async function revokeGuest(
  client: KernelClient,
  credential: Credential,
): Promise<void> {
  const open: ClientCallRequest = {
    name: 'open',
    args: [LOGOUT, StoreOptions.write],
  };
  const opened = await client.invoke(withCredential(open, credential));
  const fd = openedFd(opened);
  if (fd === undefined) return;

  const write: StoreCallRequest = {
    name: 'write',
    args: [fd, Bytes.empty, WriteOptions.overwrite],
  };
  await client.invoke(write);

  const close: StoreCallRequest = { name: 'close', args: [fd] };
  await client.invoke(close);
}

/** 把 socket 的字节流切成行；连接关闭时结束。 */
async function* readLines(socket: Socket): AsyncGenerator<string> {
  let buffer = '';
  let wake: (() => void) | undefined;
  let closed = false;

  const notify = () => {
    const resume = wake;
    wake = undefined;
    resume?.();
  };
  const onData = (chunk: string) => {
    buffer += chunk;
    notify();
  };
  const onClose = () => {
    closed = true;
    notify();
  };

  socket.on('data', onData);
  socket.on('close', onClose);
  socket.on('error', onClose);

  try {
    while (true) {
      const index = buffer.indexOf('\n');
      if (index !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        yield line;
        continue;
      }
      if (closed) return;
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  } finally {
    socket.off('data', onData);
    socket.off('close', onClose);
    socket.off('error', onClose);
  }
}

function parseClientFrame(line: string): ClientFrame | undefined {
  const value = parseJson(line);
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (record['kind'] !== 'call') return undefined;

  const id = record['id'];
  const request = record['request'];
  if (typeof id !== 'string' || request === undefined) return undefined;

  const frame: ClientFrame = {
    kind: 'call',
    id,
    request: fromWire(request) as ClientCallRequest,
  };

  const credential = record['credential'];
  if (credential === undefined) return frame;
  if (!credential || typeof credential !== 'object') return undefined;

  const fields = credential as Record<string, unknown>;
  const uid = fields['uid'];
  const token = fields['token'];
  if (typeof uid !== 'string' || typeof token !== 'string') return undefined;
  return { ...frame, credential: credentialOf.create(uid, token) };
}

function parseJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

function send(socket: Socket, frame: ServerFrame): void {
  if (socket.destroyed) return;
  socket.write(`${JSON.stringify(toWire(frame))}\n`);
}
