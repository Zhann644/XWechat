import type { Credential } from '@utils/cred';
import type { StoreCallRequest } from '@kernel';
import type { ClientCallRequest } from './protocol';

/**
 * 用连接上缓存的 Credential 补齐请求。
 *
 * 哪些方法第一个参数是 Credential 由 Store 契约决定（见 src/kernel/store.ts）；
 * 逐个 case 写是为了让 TS 校验补完后的参数元组。新增带 Credential 的方法时，
 * 这里必须同步加 case。
 */
export function withCredential(
  request: ClientCallRequest,
  credential: Credential,
): StoreCallRequest {
  switch (request.name) {
    case 'open':
      return { name: 'open', args: [credential, ...request.args] };
    case 'rename':
      return { name: 'rename', args: [credential, ...request.args] };
    case 'unlink':
      return { name: 'unlink', args: [credential, ...request.args] };
    case 'getattr':
      return { name: 'getattr', args: [credential, ...request.args] };
    case 'mkdir':
      return { name: 'mkdir', args: [credential, ...request.args] };
    case 'rmdir':
      return { name: 'rmdir', args: [credential, ...request.args] };
    case 'watch':
      return { name: 'watch', args: [credential, ...request.args] };
    default:
      // read / write / readdir / close 只用 fd。
      return request;
  }
}
