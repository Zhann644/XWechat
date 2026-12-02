/**
 * gateway 自己的身份：握手带来的 uid + token，完整保存在连接上。
 * token 只属于 gateway 这一层，kernel 的 Credential 只拿 uid。
 */
export type GatewayIdentity = {
  readonly uid: string;
  readonly token: string;
};

export type AuthResult =
  | { readonly ok: true; readonly identity: GatewayIdentity }
  | { readonly ok: false; readonly error: string };

/**
 * 校验客户端握手。
 *
 * 登录与账号的具体形态还没定，现在一律放行，只把 uid / token 都留在
 * GatewayIdentity 里。以后在这里查账号库、验 token、拒绝非法 uid——
 * 校验完成后仍然只把 uid 交给 kernel。
 */
export function verifyCredential(uid: string, token: string): AuthResult {
  return { ok: true, identity: { uid, token } };
}
