import { Bytes } from '@kernel';

/** token 节点直接返回 token 文本。 */
export function tokenOf(value: Bytes): string | undefined {
  const token = Bytes.to(value);
  return token === '' ? undefined : token;
}
