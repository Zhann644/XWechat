/**
 * 浏览器侧的 gateway 协议类型与字节编码。
 *
 * 这里只描述 gateway 的 call/return 线格式，不 import kernel 的 Store 契约，
 * 也不包含任何 store 业务函数。浏览器直接通过 gateway 的 WebSocket 发这些帧。
 */

export type Credential = { readonly uid: string; readonly token: string };

export type StorePathWire = {
  readonly absolute: string;
  readonly relative: string;
};

export type StoreOptions = { readonly read: boolean; readonly write: boolean };
export type ReadDirOptions = {
  readonly offset: number;
  readonly limit: number;
};
export type ReadOptions = { readonly offset: number; readonly limit: number };
export type WriteOptions = { readonly append: boolean };

export type WatchEventKind = 'created' | 'updated' | 'deleted' | 'renamed';

/** gateway 主动推来的 watch 事件；path 是绝对路径。 */
export type WatchEvent = {
  readonly kind: WatchEventKind;
  readonly path: string;
  readonly from?: string;
  readonly at: number;
  readonly seq: number;
};

export type WatchOptions = {
  /** 默认 false：只监听 path 自身和直接子项。 */
  readonly recursive?: boolean;
};

export type ClientRequest = {
  readonly name: string;
  readonly args: readonly unknown[];
};

export type ClientFrame = {
  readonly kind: 'call';
  readonly id: string;
  readonly credential?: Credential;
  readonly request: ClientRequest;
};

export type OuterResult =
  | { readonly ok: true; readonly value: InnerResult }
  | { readonly ok: false; readonly error: string };

export type InnerResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

export type ServerFrame =
  | { readonly kind: 'error'; readonly error: string }
  | {
      readonly kind: 'return';
      readonly id: string;
      readonly result: OuterResult;
    }
  | {
      readonly kind: 'event';
      readonly watch: string;
      readonly event: WatchEvent;
    };

export type Failure = { readonly ok: false; readonly error: string };
export type Success<T> = { readonly ok: true; readonly value: T };
export type Outcome<T> = Success<T> | Failure;

export const READ_ALL: ReadOptions = {
  offset: 0,
  limit: Number.MAX_SAFE_INTEGER,
};
export const READDIR_ALL: ReadDirOptions = {
  offset: 0,
  limit: Number.MAX_SAFE_INTEGER,
};
export const READWRITE: StoreOptions = { read: true, write: true };
export const OVERWRITE: WriteOptions = { append: false };
export const OPEN_READ: StoreOptions = { read: true, write: false };
export const OPEN_WRITE: StoreOptions = { read: false, write: true };

export type WireBytes = {
  readonly __bytes: 'Bytes';
  readonly data: string;
};

export function ok<T>(value: T): Success<T> {
  return { ok: true, value };
}

export function fail<T>(error: string): Outcome<T> {
  return { ok: false, error };
}

/** 客户端只认 gateway 的路径形状；absolute/relative 由 gateway 原样转发。 */
export function target(path: string): StorePathWire {
  return { absolute: path, relative: path };
}

export function encodeText(text: string): WireBytes {
  return {
    __bytes: 'Bytes',
    data: bytesToBase64(new TextEncoder().encode(text)),
  };
}

export function encodeEmpty(): WireBytes {
  return { __bytes: 'Bytes', data: '' };
}

/** 解出 gateway 返回的字节；不是 Bytes 时返回 undefined。 */
export function decodeText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return undefined;
  if (value['__bytes'] !== 'Bytes' || typeof value['data'] !== 'string')
    return undefined;
  try {
    return new TextDecoder().decode(base64ToBytes(value['data']));
  } catch {
    return undefined;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  // eslint-disable-next-line no-restricted-syntax
  return typeof value === 'object' && value !== null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk)
    binary += String.fromCharCode(
      ...bytes.subarray(offset, Math.min(bytes.length, offset + chunk)),
    );
  return btoa(binary);
}

function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}
