import type {
  StoreCallRequest,
  StoreCallResult,
  StoreError,
  StoreFd,
} from '@kernel';
import type { Credential } from '@utils/cred';
import type { KernelClient } from '@transport/client';
import {
  Bytes,
  StoreOptions,
  StorePath,
  WriteOptions,
  fromWire,
} from '@kernel';
import { Credential as credentialOf } from '@utils/cred';
import { Path } from '@utils/path';
import { tokenOf } from './auth';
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
const VERIFY = StorePath.of(Path.from('/account/verify') ?? Path.root);
const GATEWAY_IDENTITY = credentialOf.create('0', '');
const GATEWAY_UID = '0';
const AUTH_PATHS = [
  '/account/token',
  '/account/register',
  '/account/login',
  '/account/continue',
];

export type GatewayIo = {
  readonly lines: AsyncIterable<string>;
  send(frame: ServerFrame): void;
  registerWatch(fd: StoreFd): void;
  unregisterWatch(fd: StoreFd): void;
  onInvalidate(listener: () => void): () => void;
  close(): void;
};

export async function serveConnection(
  io: GatewayIo,
  client: KernelClient,
): Promise<void> {
  let identity: Credential | undefined;
  let guest: Credential | undefined;
  let promoted = false;

  const tokenFds = new Set<StoreFd>();
  const continueFds = new Set<StoreFd>();
  const continueUidFds = new Set<StoreFd>();
  const continueTokenFds = new Set<StoreFd>();
  const promotionFds = new Set<StoreFd>();
  const logoutFds = new Set<StoreFd>();
  const watchFds = new Set<StoreFd>();
  const clearFds = (): void => {
    tokenFds.clear();
    continueFds.clear();
    continueUidFds.clear();
    continueTokenFds.clear();
    promotionFds.clear();
    logoutFds.clear();
    for (const fd of watchFds) io.unregisterWatch(fd);
    watchFds.clear();
  };
  const unsubscribeInvalidate = io.onInvalidate(clearFds);

  try {
    for await (const line of io.lines) {
      if (line.trim() === '') continue;

      const frame = parseClientFrame(line);
      if (frame === undefined) {
        io.send({ kind: 'error', error: 'invalid frame' });
        break;
      }

      const credential = frame.credential ?? identity ?? ANONYMOUS;

      // uid=0 是 gateway 内部身份，客户端不能以任何形式使用。
      if (credential.uid === GATEWAY_UID) {
        sendCallError(io, frame.id, 'invalid argument');
        continue;
      }

      // /account/verify 和 /account/0 只给 gateway 内部使用。
      if (isForbiddenRequest(frame.request)) {
        sendCallError(io, frame.id, 'invalid argument');
        continue;
      }

      // token/register/login/continue 本身用于建立身份，跳过校验；
      // 其余带路径的操作，先让 AccountStore 核验客户端身份。
      if (needsVerification(frame.request)) {
        const verified = await verifyCredential(client, credential);
        if (!verified) {
          sendCallError(io, frame.id, 'permission denied');
          continue;
        }
      }

      const result = await client.invoke(
        withCredential(frame.request, credential),
      );

      if (frame.request.name === 'open')
        rememberOpen(frame.request, result, {
          tokenFds,
          continueFds,
          continueUidFds,
          continueTokenFds,
          promotionFds,
          logoutFds,
        });
      else if (frame.request.name === 'watch') {
        const fd = readFd(result);
        if (fd !== undefined) {
          watchFds.add(fd);
          io.registerWatch(fd);
        }
      } else if (frame.request.name === 'read') {
        const fd = frame.request.args[0];
        if (tokenFds.has(fd)) {
          const token = readToken(result);
          if (token !== undefined) {
            guest = credentialOf.create('', token);
            identity = guest;
          }
        } else if (continueUidFds.has(fd)) {
          const uid = readToken(result);
          if (uid !== undefined) {
            identity = credentialOf.create(uid, credential.token);
            guest = undefined;
          }
        } else if (continueTokenFds.has(fd)) {
          // token 子节点只做读取；身份已在 uid 子节点建立。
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
        continueUidFds.delete(fd);
        continueTokenFds.delete(fd);
        promotionFds.delete(fd);
        logoutFds.delete(fd);
        if (watchFds.delete(fd)) io.unregisterWatch(fd);
      }

      io.send({ kind: 'return', id: frame.id, result });
    }
  } finally {
    unsubscribeInvalidate();
    for (const fd of watchFds) {
      io.unregisterWatch(fd);
      try {
        await client.invoke({ name: 'close', args: [fd] });
      } catch {
        /* 断连清理失败就算了 */
      }
    }
    watchFds.clear();

    if (guest !== undefined && !promoted)
      try {
        await revokeGuest(client, guest);
      } catch {
        /* 断连清理失败就算了 */
      }

    io.close();
  }
}

function sendCallError(io: GatewayIo, id: string, error: StoreError): void {
  io.send({
    kind: 'return',
    id,
    result: { ok: true, value: { ok: false, error } },
  });
}

/** uid=0 和 /account/verify 只给 gateway 内部使用。 */
function isForbiddenRequest(request: ClientCallRequest): boolean {
  return requestPaths(request).some((path) => {
    if (path === '/account/verify' || path.startsWith('/account/verify/'))
      return true;
    if (path === '/account/0' || path.startsWith('/account/0/')) return true;
    return false;
  });
}

/**
 * token/register/login/continue 用来建立身份，不校验；
 * 其余带路径的操作先走 /account/verify。fd 动作已经在 open 时校验过。
 */
function needsVerification(request: ClientCallRequest): boolean {
  if (
    request.name === 'read' ||
    request.name === 'write' ||
    request.name === 'readdir' ||
    request.name === 'close'
  )
    return false;

  const paths = requestPaths(request);
  if (paths.length === 0) return false;
  return paths.some((path) => !isAuthPath(path));
}

function isAuthPath(path: string): boolean {
  for (const base of AUTH_PATHS)
    if (path === base || path.startsWith(`${base}/`)) return true;

  return false;
}

function requestPaths(request: ClientCallRequest): string[] {
  switch (request.name) {
    case 'open':
    case 'getattr':
    case 'unlink':
    case 'rmdir':
    case 'mkdir':
    case 'watch':
      return pathOf(request.args[0]);
    case 'rename':
      return [...pathOf(request.args[0]), ...pathOf(request.args[1])];
    default:
      return [];
  }
}

function pathOf(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const absolute = (value as { readonly absolute?: unknown }).absolute;
  if (!absolute) return [];
  return [String(absolute)];
}

/** gateway 用 uid=0 调 /account/verify，payload 是客户端身份。 */
async function verifyCredential(
  client: KernelClient,
  credential: Credential,
): Promise<boolean> {
  if (credential.uid === GATEWAY_UID) return false;

  const open = await client.invoke(
    withCredential(
      {
        name: 'open',
        args: [VERIFY, StoreOptions.write],
      },
      GATEWAY_IDENTITY,
    ),
  );
  const fd = openedFd(open);
  if (fd === undefined) return false;

  const write = await client.invoke({
    name: 'write',
    args: [
      fd,
      Bytes.from(`${credential.uid}\0${credential.token}`),
      WriteOptions.overwrite,
    ],
  });
  await client.invoke({ name: 'close', args: [fd] });
  return succeeded(write);
}

type FdSets = {
  readonly tokenFds: Set<StoreFd>;
  readonly continueFds: Set<StoreFd>;
  readonly continueUidFds: Set<StoreFd>;
  readonly continueTokenFds: Set<StoreFd>;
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
  else if (target === '/account/continue/uid') sets.continueUidFds.add(fd);
  else if (target === '/account/continue/token') sets.continueTokenFds.add(fd);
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

function readFd(result: StoreCallResult): StoreFd | undefined {
  if (!result.ok || !result.value.ok) return undefined;
  const value = result.value.value;
  return typeof value === 'string' ? value : undefined;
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
