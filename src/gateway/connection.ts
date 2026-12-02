import type { Socket } from 'node:net';
import type { KernelClient } from '@kernel';
import { fromWire, toWire } from '@kernel';
import type { GatewayIdentity } from './auth';
import { verifyCredential } from './auth';
import type { ClientCallRequest, ClientFrame, ServerFrame } from './protocol';
import { withCredential } from './request';

/**
 * 一条客户端连接 = 一个独立的 async 任务（Node 里对应你说的「单开线程」）：
 * 局部变量 identity 保存这次连接的身份（含 token），while 循环逐帧处理。
 *
 * - 握手成功前只接受 hello，成功后把 GatewayIdentity 存进 identity；
 * - 之后的 call 帧不再带身份，由 withCredential 补齐后转给 kernel；
 * - 任何一帧不合法就回 error 并结束这条连接，不影响其他连接。
 */
export async function serveConnection(
  socket: Socket,
  client: KernelClient,
): Promise<void> {
  socket.setEncoding('utf8');

  // 这条连接的身份，握手成功后才有值。
  let identity: GatewayIdentity | undefined;

  for await (const line of readLines(socket)) {
    if (line.trim() === '') continue;

    const frame = parseClientFrame(line);
    if (frame === undefined) {
      send(socket, { kind: 'error', error: 'invalid frame' });
      break;
    }

    // ----- 握手

    if (identity === undefined) {
      if (frame.kind !== 'hello') {
        send(socket, { kind: 'error', error: 'handshake required' });
        break;
      }

      const auth = verifyCredential(frame.uid, frame.token);
      if (!auth.ok) {
        send(socket, { kind: 'error', error: auth.error });
        break;
      }

      identity = auth.identity;
      send(socket, { kind: 'welcome' });
      continue;
    }

    if (frame.kind === 'hello') {
      send(socket, { kind: 'error', error: 'already handshaken' });
      break;
    }

    // ----- 文件系统请求：用连接上的身份补齐 Credential

    const result = await client.invoke(withCredential(frame.request, identity));
    send(socket, { kind: 'return', id: frame.id, result });
  }

  socket.end();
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

  switch (record['kind']) {
    case 'hello': {
      const uid = record['uid'];
      const token = record['token'];
      if (typeof uid !== 'string' || typeof token !== 'string') return undefined;
      return { kind: 'hello', uid, token };
    }
    case 'call': {
      const id = record['id'];
      const request = record['request'];
      if (typeof id !== 'string' || request === undefined) return undefined;
      return {
        kind: 'call',
        id,
        request: fromWire(request) as ClientCallRequest,
      };
    }
    default:
      return undefined;
  }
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
