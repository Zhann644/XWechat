import { Bytes, Bytes2JSON, Credential } from '@kernel';

/**
 * gateway 只解析 continue 的返回值，把当前会话缓存成 Credential。
 * token 的签发、存储、校验全部在 AccountStore；gateway 不做认证判断。
 */
export function sessionOf(value: Bytes): Credential | undefined {
  const record = Bytes2JSON<Record<string, unknown>>(value);
  if (record === undefined || typeof record !== 'object') return undefined;

  const uid = record['uid'];
  const token = record['token'];
  if (typeof uid !== 'string' || typeof token !== 'string') return undefined;
  return Credential.create(uid, token);
}
