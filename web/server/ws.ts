import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';

/**
 * 一个只够本项目用的 RFC 6455 服务端实现。
 *
 * 浏览器只发文本 JSON，也不使用扩展；这里支持：
 * - 握手（Sec-WebSocket-Accept）
 * - 文本 / 继续帧 / ping / pong / close
 * - 客户端掩码、长度分片、4 MiB 上限
 *
 * 不引入 ws 等依赖，避免为一条本地回环连接增加供应链。
 */

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const WS_MAX_MESSAGE = 4 * 1024 * 1024;

const OP_CONTINUATION = 0x0;
const OP_TEXT = 0x1;
const OP_BINARY = 0x2;
const OP_CLOSE = 0x8;
const OP_PING = 0x9;
const OP_PONG = 0xa;

export type WsHandlers = {
  readonly onMessage: (text: string) => void;
  readonly onClose: () => void;
};

export class WebSocketConnection {
  private readonly socket: Socket;
  private readonly handlers: WsHandlers;
  private buffer: Buffer = Buffer.alloc(0);
  private fragments: Buffer[] = [];
  private fragmentBytes = 0;
  private fragmentOpcode: number | undefined;
  private closed = false;
  private closeEmitted = false;

  private constructor(socket: Socket, handlers: WsHandlers) {
    this.socket = socket;
    this.handlers = handlers;

    socket.setNoDelay(true);
    socket.on('data', (chunk: Buffer) => this.feed(chunk));
    socket.on('close', () => this.emitClose());
    socket.on('end', () => this.emitClose());
    socket.on('error', () => this.destroy());
  }

  /** 握手成功后创建；调用前应先校验 HTTP 头。 */
  static accept(
    request: IncomingMessage,
    socket: Socket,
    head: Buffer,
    handlers: WsHandlers,
  ): WebSocketConnection | string {
    const key = request.headers['sec-websocket-key'];
    const version = request.headers['sec-websocket-version'];
    if (typeof key !== 'string' || key === '')
      return 'missing sec-websocket-key';
    if (version !== '13') return 'unsupported sec-websocket-version';
    if (
      !request.headers.upgrade ||
      request.headers.upgrade.toLowerCase() !== 'websocket'
    )
      return 'not a websocket upgrade';

    const accept = createHash('sha1').update(`${key}${GUID}`).digest('base64');

    try {
      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          '',
          '',
        ].join('\r\n'),
      );
    } catch {
      socket.destroy();
      return 'handshake write failed';
    }

    const connection = new WebSocketConnection(socket, handlers);
    // head 里可能已经有第一帧；放到微任务里，让调用方先拿到 connection。
    if (head.length > 0) queueMicrotask(() => connection.feed(head));
    return connection;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  sendJson(value: unknown): void {
    const text = JSON.stringify(value);
    if (text === undefined) return;
    this.sendText(text);
  }

  sendText(text: string): void {
    if (this.closed) return;
    this.writeFrame(OP_TEXT, Buffer.from(text, 'utf8'));
  }

  close(code = 1000, reason = ''): void {
    if (this.closed) return;
    this.closed = true;

    const reasonBytes = Buffer.from(reason, 'utf8').subarray(0, 123);
    const payload = Buffer.alloc(2 + reasonBytes.length);
    payload.writeUInt16BE(code, 0);
    reasonBytes.copy(payload, 2);
    this.writeFrame(OP_CLOSE, payload);
    this.socket.end();
  }

  private feed(chunk: Buffer): void {
    if (this.closed) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);

    for (;;) {
      const decoded = decodeFrame(this.buffer);
      if (!decoded.ok) {
        this.fail(decoded.code, decoded.reason);
        return;
      }
      if (decoded.frame === undefined) return;

      this.buffer = decoded.rest;
      this.handleFrame(decoded.frame);
      if (this.closed) return;
    }
  }

  private handleFrame(frame: DecodedFrame): void {
    const { fin, opcode, payload } = frame;

    if (opcode === OP_CLOSE) {
      const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
      this.closed = true;
      this.writeFrame(
        OP_CLOSE,
        payload.length >= 2 ? payload : Buffer.alloc(0),
      );
      this.socket.end();
      this.emitClose();
      if (code === 1000) return;
      return;
    }
    if (opcode === OP_PING) {
      this.writeFrame(OP_PONG, payload);
      return;
    }
    if (opcode === OP_PONG) return;

    if (opcode === OP_CONTINUATION) {
      if (this.fragmentOpcode === undefined) {
        this.fail(1002, 'unexpected continuation frame');
        return;
      }
      this.pushFragment(payload);
      if (this.closed) return;
      if (fin) this.finishMessage();
      return;
    }

    if (opcode !== OP_TEXT && opcode !== OP_BINARY) {
      this.fail(1002, 'unsupported opcode');
      return;
    }
    if (this.fragmentOpcode !== undefined) {
      this.fail(1002, 'new message inside fragmented message');
      return;
    }

    this.fragmentOpcode = opcode;
    this.fragments = [];
    this.fragmentBytes = 0;
    this.pushFragment(payload);
    if (this.closed) return;
    if (fin) this.finishMessage();
  }

  private pushFragment(payload: Buffer): void {
    this.fragmentBytes += payload.length;
    if (this.fragmentBytes > WS_MAX_MESSAGE) {
      this.fail(1009, 'message too large');
      return;
    }
    this.fragments.push(payload);
  }

  private finishMessage(): void {
    const opcode = this.fragmentOpcode;
    const data = Buffer.concat(this.fragments, this.fragmentBytes);
    this.fragments = [];
    this.fragmentBytes = 0;
    this.fragmentOpcode = undefined;

    if (opcode === OP_BINARY) {
      this.fail(1003, 'binary frames are not supported');
      return;
    }
    if (opcode !== OP_TEXT) return;
    if (!isUtf8(data)) {
      this.fail(1007, 'invalid utf-8');
      return;
    }
    this.handlers.onMessage(data.toString('utf8'));
  }

  private writeFrame(opcode: number, payload: Buffer): void {
    if (this.socket.destroyed) return;
    try {
      this.socket.write(encodeFrame(opcode, payload));
    } catch {
      this.destroy();
    }
  }

  private fail(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = true;
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
    payload.writeUInt16BE(code, 0);
    payload.write(reason, 2, 'utf8');
    this.writeFrame(OP_CLOSE, payload);
    this.socket.end();
    this.emitClose();
  }

  private destroy(): void {
    this.closed = true;
    this.socket.destroy();
    this.emitClose();
  }

  private emitClose(): void {
    if (this.closeEmitted) return;
    this.closeEmitted = true;
    this.closed = true;
    this.handlers.onClose();
  }
}

type DecodedFrame = {
  readonly fin: boolean;
  readonly opcode: number;
  readonly payload: Buffer;
};

type DecodeResult =
  | {
      readonly ok: true;
      readonly frame: DecodedFrame | undefined;
      readonly rest: Buffer;
    }
  | { readonly ok: false; readonly code: number; readonly reason: string };

function decodeFrame(buffer: Buffer): DecodeResult {
  if (buffer.length < 2) return { ok: true, frame: undefined, rest: buffer };

  const first = buffer[0];
  const second = buffer[1];
  if (first === undefined || second === undefined)
    return { ok: true, frame: undefined, rest: buffer };

  const fin = (first & 0x80) !== 0;
  const rsv = first & 0x70;
  const opcode = first & 0x0f;
  const masked = (second & 0x80) !== 0;
  let length = second & 0x7f;
  let offset = 2;

  if (rsv !== 0) return { ok: false, code: 1002, reason: 'rsv bits set' };
  if (!masked)
    return { ok: false, code: 1002, reason: 'client frames must be masked' };

  if (length === 126) {
    if (buffer.length < 4) return { ok: true, frame: undefined, rest: buffer };
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return { ok: true, frame: undefined, rest: buffer };
    const big = buffer.readBigUInt64BE(2);
    if (big > BigInt(WS_MAX_MESSAGE))
      return { ok: false, code: 1009, reason: 'message too large' };
    length = Number(big);
    offset = 10;
  }

  if (length > WS_MAX_MESSAGE)
    return { ok: false, code: 1009, reason: 'message too large' };

  const isControl = opcode >= 0x8;
  if (isControl && (!fin || length > 125))
    return { ok: false, code: 1002, reason: 'invalid control frame' };

  const maskOffset = offset;
  offset += 4;
  if (buffer.length < offset + length)
    return { ok: true, frame: undefined, rest: buffer };

  const mask = buffer.subarray(maskOffset, maskOffset + 4);
  const payload = Buffer.allocUnsafe(length);
  for (let index = 0; index < length; index += 1) {
    const source = buffer[offset + index] ?? 0;
    const key = mask[index % 4] ?? 0;
    payload[index] = source ^ key;
  }

  return {
    ok: true,
    frame: { fin, opcode, payload },
    rest: buffer.subarray(offset + length),
  };
}

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length;
  let header: Buffer;
  if (length <= 125) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = length;
  } else if (length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payload]);
}

/** 给 HTTP upgrade 失败时用的最小响应，直接关连接。 */
export function rejectUpgrade(
  socket: Socket,
  status: number,
  message: string,
): void {
  const body = `${message}\n`;
  try {
    socket.write(
      [
        `HTTP/1.1 ${status} ${message}`,
        'Connection: close',
        'Content-Type: text/plain; charset=utf-8',
        `Content-Length: ${Buffer.byteLength(body)}`,
        '',
        body,
      ].join('\r\n'),
    );
  } catch {
    /* ignore */
  }
  socket.destroy();
}
