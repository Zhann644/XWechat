import { ulid } from 'ulid';
import { MethodName, MethodUnion } from '@utils/method';
import { Credential } from '@utils/cred';
import { Path } from '@utils/path';
import { Kernel } from './kernel';
import type { Registry } from '@std/registry';
import { Store } from './store';

// ----- constructor

export type StoreConstructor = new (
  registry: Registry,
  kernel: Kernel,
) => Store;

// ----- stat

export type StoreType = 'f' | 'd';

export type StoreStat = {
  readonly type: StoreType;
  readonly size: number;
};

// ----- path

/**
 * 一次调用的路径有两个视角：
 * - relative：相对本 store 的挂载点，业务逻辑一律用它，store 不需要知道自己挂在哪；
 * - absolute：全局命名空间里的位置，fd 用它，因为句柄回到上一层后要靠它重新路由。
 *
 * 句柄同时留下两者，所以路由层由 fd 反查 store 不需要额外缓存，
 * 具体 store 读句柄时也直接拿 relative。
 */
export type StorePath = {
  readonly absolute: Path;
  readonly relative: Path;
};

function of(path: Path): StorePath;
function of(absolute: Path, relative: Path): StorePath;
function of(a: Path, b?: Path): StorePath {
  if (b === undefined) return { absolute: a, relative: a };
  return { absolute: a, relative: b };
}

export const StorePath = { of };

// ----- fd/handle

/**
 * 不透明句柄 id。运行时就是 string，但类型上不与普通字符串互通，
 * 免得 open() 的路径和 read() 的句柄互相传错时编译器一声不吭。
 */
export type StoreFd = string;

export const StoreFd = {
  generate(): StoreFd {
    return ulid() as StoreFd;
  },
};

export class StoreHandle {
  readonly fd: StoreFd;
  readonly type: StoreType;
  readonly path: StorePath;
  readonly options: StoreOptions;
  /** open 时的身份快照：continue / logout 这类节点靠它拿 uid / token。 */
  readonly credential: Credential;

  private constructor(
    fd: StoreFd,
    type: StoreType,
    path: StorePath,
    options: StoreOptions,
    credential: Credential,
  ) {
    this.fd = fd;
    this.type = type;
    this.path = path;
    this.options = options;
    this.credential = credential;
  }

  /**
   * 只在 Store 内部使用：调用方已经在一次 kernel.invoke 里，这里再进一次
   * kernel 只会自我串行，所以直接操作注册表。
   */
  static async create(
    registry: Registry,
    type: StoreType,
    path: StorePath,
    options: StoreOptions,
    credential: Credential,
  ): Promise<StoreResult<StoreHandle>> {
    const handle = new StoreHandle(
      StoreFd.generate(),
      type,
      path,
      options,
      credential,
    );
    const result = registry.registerHandle(handle);
    if (!result.ok) return result;
    return StoreResult.ok(handle);
  }

  can(options: StoreOptions): boolean {
    if (options.read && !this.options.read) return false;
    if (options.write && !this.options.write) return false;
    return true;
  }
}

// ----- error/result

export type StoreError =
  | 'not a directory'
  | 'is a directory'
  | 'not found'
  | 'already exists'
  | 'fd already exists'
  | 'fd not exists'
  | 'directory not empty'
  | 'invalid argument'
  | 'permission denied';

/** ok() 的无参重载返回 StoreResult<void>，此时 value 就是 undefined。 */
export type StoreResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: StoreError };

function ok(): StoreResult<void>;
function ok<T>(value: T): StoreResult<T>;
function ok<T>(value?: T): StoreResult<T | void> {
  if (value === undefined) return { ok: true, value: undefined };
  return { ok: true, value };
}

export const StoreResult = {
  ok,
  error(error: StoreError): StoreResult<never> {
    return { ok: false, error };
  },
};

// ----- method

/** 一次 store 调用：方法名 + 参数。kernel 按名字索引 store，不做别的检测。 */
export type StoreCallRequest = MethodUnion<Store>;

/** fn 的联合类型：'open' | 'read' | 'write' | ...。 */
export type StoreCallFn = MethodName<Store>;

/**
 * 从 /group/<gid>/messages/<mid>/body 这类路径模板提取参数元组。
 *
 * 这里只关心“有几个参数”，不把占位符名字带进类型：
 * 运行时参数永远是 string，所以 handler 里应该是 gid: string、mid: string，
 * 而不是 gid: "gid"、mid: "mid"。
 */
export type PathParams<Pattern extends string> =
  Pattern extends `${string}<${string}>${infer Rest}`
    ? [string, ...PathParams<Rest>]
    : [];

/**
 * 数据驱动路由：fn + on + handle。
 *
 * handle 的参数顺序：
 *   1. 该方法原本的参数，例如 open(cred, path, options)；
 *   2. 路径模板参数，例如 gid、mid。
 */
export type StoreRouteHandler<
  Fn extends StoreCallFn,
  Pattern extends string,
> = (
  ...args: [...Parameters<Store[Fn]>, ...PathParams<Pattern>]
) => ReturnType<Store[Fn]>;

export type StoreRoute<
  Fn extends StoreCallFn = StoreCallFn,
  Pattern extends string = string,
> = {
  readonly fn: Fn;
  readonly on: Pattern;
  readonly handle: StoreRouteHandler<Fn, Pattern>;
};

export type StoreCallError =
  'call failed' | 'master store not exists' | 'store method not exists';

/**
 * invoke 的 Ok 载荷：store 方法返回的那个 Result（业务结果），
 * 外层 Result 只表示"传输是否成功"。所以这里是 StoreResult<unknown>。
 */
export type StoreCallResult =
  | { readonly ok: true; value: StoreResult<unknown> }
  | { readonly ok: false; error: StoreCallError };

export const StoreCallResult = {
  ok(value: StoreResult<unknown>): StoreCallResult {
    return { ok: true, value };
  },
  error(error: StoreCallError): StoreCallResult {
    return { ok: false, error };
  },
};

// ----- bytes

/**
 * store 之间流动的数据一律是字节：文本自己编解码，二进制（附件）直接走字节。
 */
export type Bytes = Uint8Array;

export type WireBytes = { readonly data: string; readonly __bytes: 'Bytes' };

export const Bytes = {
  empty: new Uint8Array(0) as Bytes,
  decoder: new TextDecoder(),
  encoder: new TextEncoder(),

  from(str: string): Bytes {
    return Bytes.encoder.encode(str);
  },
  to(data: Bytes): string {
    return Bytes.decoder.decode(data);
  },
  fromWire(text: WireBytes): Bytes {
    // Uint8Array 的 base64 方法还没在所有 node 里落地，走 Buffer 更稳。
    return new Uint8Array(Buffer.from(text.data, 'base64'));
  },
  toWire(bytes: Bytes): WireBytes {
    const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { data: view.toString('base64'), __bytes: 'Bytes' };
  },
  /**
   * 按 ReadOptions 切一块并复制：返回的字节与 store 内部缓冲不共享，
   * 读方随便改。offset 越界返回空块，读方用空块判断结尾。
   */
  slice(bytes: Bytes, options: ReadOptions): Bytes {
    const offset = Math.max(0, options.offset);
    if (offset >= bytes.length) return Bytes.empty;
    // 跨进程传输时 Infinity 可能已经变成 null/undefined，这里一律当"读到尾"。
    const limit =
      typeof options.limit === 'number' && Number.isFinite(options.limit)
        ? options.limit
        : Number.POSITIVE_INFINITY;
    return bytes.slice(offset, Math.min(bytes.length, offset + limit));
  },
};

// ----- options

/** open 时申请的权限。 */
export type StoreOptions = {
  readonly read: boolean;
  readonly write: boolean;
};

export const StoreOptions = {
  read: { read: true, write: false },
  write: { read: false, write: true },
  readWrite: { read: true, write: true },
};

/**
 * 一次 read 的范围：从 offset 起最多 limit 字节。
 * 大文件靠分块读，不让一次调用把整个附件拖进内存；返回空块即读到尾。
 */
export type ReadOptions = {
  readonly offset: number;
  readonly limit: number;
};

export const ReadOptions = {
  /** 一次读完（知道对象很小时用）。用有限值，Infinity 过不了 JSON。 */
  all: { offset: 0, limit: Number.MAX_SAFE_INTEGER } as ReadOptions,
  /** 流式读的一块。 */
  chunk(offset: number, limit: number): ReadOptions {
    return { offset, limit };
  },
};

/** readdir 的分页参数，和 read 的字节片是两套 API。 */
export type ReadDirOptions = {
  readonly offset: number;
  readonly limit: number;
};

export const ReadDirOptions = {
  all: { offset: 0, limit: Number.MAX_SAFE_INTEGER } as ReadDirOptions,
  page(offset: number, limit: number): ReadDirOptions {
    return { offset, limit };
  },
};

// ----- watch

export type WatchEventKind = 'created' | 'updated' | 'deleted' | 'renamed';

/** Store 发布的相对事件；Kernel 补成绝对路径并加 seq。 */
export type StoreEvent = {
  readonly kind: WatchEventKind;
  readonly path: string;
  readonly from?: string;
  readonly at: number;
};

/** 对外可见的事件：path 是绝对路径。 */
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

/** KernelServer 写到 kernel 连接的 sink。 */
export type KernelWatchSink = (watch: StoreFd, event: WatchEvent) => void;

/** 按 offset/limit 切名字列表。 */
export function readdirPage<T>(
  items: readonly T[],
  options: ReadDirOptions,
): T[] {
  const start = Math.max(0, Math.trunc(options.offset));
  const end = start + Math.max(0, Math.trunc(options.limit));
  return items.slice(start, end);
}

/**
 * 一次 write 的落点：
 * - append=true 追加到末尾，流式上传就靠它；
 * - append=false 从头覆盖，数据比原内容短就截断（写整个文件）。
 */
export type WriteOptions = {
  readonly append: boolean;
};

export const WriteOptions = {
  overwrite: { append: false } as WriteOptions,
  append: { append: true } as WriteOptions,
};

// ----- net

// 同一个 socket 上跑三种帧：hello 握手、call 请求、return 回帧。
// call 的 request/args 由具体 store 方法解释；return 的外层只表示传输是否成功，
// 内层 result 才是 store 的业务结果。
export type StoreNetFrame =
  | { readonly kind: 'hello' }
  | {
      readonly kind: 'call';
      readonly id: string;
      readonly request: StoreCallRequest;
    }
  | {
      readonly kind: 'return';
      readonly id: string;
      readonly result: StoreCallResult;
    }
  | {
      readonly kind: 'event';
      readonly watch: StoreFd;
      readonly event: WatchEvent;
    };

function isUint8Array(v: unknown): v is Uint8Array {
  return v instanceof Uint8Array;
}

function isWireBytes(v: unknown): v is WireBytes {
  return (
    typeof v === 'object' &&
    v !== undefined &&
    (v as Record<string, unknown>)['__bytes'] === 'Bytes' &&
    typeof (v as Record<string, unknown>)['data'] === 'string'
  );
}

export function toWire(value: unknown): unknown {
  // 原始类型：null / undefined / string / number / boolean / bigint / symbol / function

  // eslint-disable-next-line no-restricted-syntax
  if (value === null || typeof value !== 'object') return value;

  // 必须在“普通对象”分支之前，否则 Uint8Array 会被按索引展开
  if (isUint8Array(value)) return Bytes.toWire(value);

  // Date 没有自有可枚举键，按普通对象走会变成 {}，所以先转成 ISO 字符串。
  if (value instanceof Date) return value.toISOString();

  // Path 要按它的字符串形式出去（带 toJSON 也没用，toWire 在 stringify 之前）。
  if (value instanceof Path) return value.toString();

  if (Array.isArray(value)) return value.map(toWire);

  // 普通对象：只保留自有可枚举字符串键
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value))
    out[key] = toWire((value as Record<string, unknown>)[key]);

  return out;
}

/** StorePath 过 JSON 会变成 `{absolute: "/a", relative: "/a"}`：两个 Path 各自被 toJSON 成了字符串。 */
function isWireStorePath(
  v: unknown,
): v is { readonly absolute: string; readonly relative: string } {
  if (!v || typeof v !== 'object') return false;
  const record = v as Record<string, unknown>;
  return (
    typeof record['absolute'] === 'string' &&
    typeof record['relative'] === 'string'
  );
}

/** 还原成真的 Path：store 里到处在用 relative.isRoot / relative.at()，不能是字符串。 */
function reviveStorePath(value: {
  readonly absolute: string;
  readonly relative: string;
}): StorePath | undefined {
  const absolute = Path.from(value.absolute);
  const relative = Path.from(value.relative);
  if (absolute === undefined || relative === undefined) return undefined;
  return { absolute, relative };
}

export function fromWire(value: unknown): unknown {
  // eslint-disable-next-line no-restricted-syntax
  if (value === null || typeof value !== 'object') return value;

  // 必须在“普通对象”分支之前识别标记对象
  if (isWireBytes(value)) return Bytes.fromWire(value);

  if (isWireStorePath(value)) {
    const path = reviveStorePath(value);
    if (path !== undefined) return path;
  }
  if (Array.isArray(value)) return value.map(fromWire);

  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value))
    out[key] = fromWire((value as Record<string, unknown>)[key]);

  return out;
}

export const StoreNetFrame = {
  toWire(frame: StoreNetFrame): unknown {
    return toWire(frame);
  },
  fromWire(value: unknown): StoreNetFrame {
    return fromWire(value) as StoreNetFrame;
  },
};
