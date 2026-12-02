import type { Socket } from 'node:net';
import type {
  Credential,
  KernelClient,
  StoreCallResult,
  StoreFd,
} from '@kernel';
import { Credential as credentialOf, fromWire, toWire } from '@kernel';
import { sessionOf } from './auth';
import type { ClientCallRequest, ClientFrame, ServerFrame } from './protocol';
import { withCredential } from './request';

/**
 * gateway 只做转发和缓存：
 * - 每条 call 帧可以带一个 Credential；没带就用缓存的身份，再没有就用空身份；
 * - 普通调用原样 invoke，权限全部由 AccountStore 判断；
 * - 客户端读 /account/continue 时，gateway 捕获返回的会话并缓存成 Credential。
 */

const ANONYMOUS = credentialOf.create('');

export async function serveConnection(
  socket: Socket,
  client: KernelClient,
): Promise<void> {
  socket.setEncoding('utf8');

  let identity: Credential | undefined;
  /** 这条连接打开过的 continue fd；读结果时用来捕获会话。 */
  const continueFds = new Set<StoreFd>();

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
      captureContinueOpen(frame.request, result, continueFds);
    } else if (frame.request.name === 'read') {
      const fd = frame.request.args[0];
      if (continueFds.has(fd)) {
        const session = captureContinueRead(result);
        if (session !== undefined) identity = session;
      }
    } else if (frame.request.name === 'close') {
      continueFds.delete(frame.request.args[0]);
    }

    send(socket, { kind: 'return', id: frame.id, result });
  }

  socket.end();
}

/** 记下 continue 的 fd，之后 read 时才能捕获会话。 */
function captureContinueOpen(
  request: ClientCallRequest,
  result: StoreCallResult,
  fds: Set<StoreFd>,
): void {
  if (request.name !== 'open') return;
  if (!result.ok || !result.value.ok) return;
  const fd = result.value.value;
  if (typeof fd !== 'string') return;
  if (request.args[0].absolute.toString() === '/account/continue')
    fds.add(fd);
}

/** continue 的 read 结果就是当前会话；guest 的 uid 为空串。 */
function captureContinueRead(
  result: StoreCallResult,
): Credential | undefined {
  if (!result.ok || !result.value.ok) return undefined;
  const value = result.value.value;
  if (!(value instanceof Uint8Array)) return undefined;
  return sessionOf(value);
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
