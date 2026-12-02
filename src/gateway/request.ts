import { Credential } from '@kernel';
import type { StoreCallRequest } from '@kernel';
import type { GatewayIdentity } from './auth';
import type { ClientCallRequest } from './protocol';

/**
 * 用连接上缓存的 GatewayIdentity 生成 kernel 的 Credential 并补齐请求。
 *
 * gateway 身份带 token，kernel 的 Credential 只有 uid；token 在 gateway 校验完
 * 就不往下传了。哪些方法第一个参数是 Credential 由 Store 契约决定
 * （见 src/kernel/store.ts），逐个 case 写是为了让 TS 校验补完后的参数元组。
 * 新增带 Credential 的方法时，这里必须同步加 case。
 */
export function withCredential(
  request: ClientCallRequest,
  identity: GatewayIdentity,
): StoreCallRequest {
  const credential = Credential.create(identity.uid);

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
    default:
      // read / write / readdir / close 只用 fd。
      return request;
  }
}
