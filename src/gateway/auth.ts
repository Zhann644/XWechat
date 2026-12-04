import { Bytes, Bytes2JSON, Credential } from '@kernel';

/**
 * gateway 只解析 store 返回的 JSON，不做认证判断。
 */

/** continue 返回 `{ uid, token }`。 */
export function sessionOf(value: Bytes): Credential | undefined {
  const record = Bytes2JSON<Record<string, unknown>>(value);
  if (record === undefined || typeof record !== 'object') return undefined;

  const uid = record['uid'];
  const token = record['token'];
  if (typeof uid !== 'string' || typeof token !== 'string') return undefined;
  return Credential.create(uid, token);
}

/** token 节点返回 `{ token, expiresAt }`。 */
export function tokenOf(value: Bytes): string | undefined {
  const record = Bytes2JSON<Record<string, unknown>>(value);
  if (record === undefined || typeof record !== 'object') return undefined;

  const token = record['token'];
  return typeof token === 'string' ? token : undefined;
}
