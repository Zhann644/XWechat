import type { Credential, StoreCallRequest, StoreCallResult } from '@kernel';
import type { GatewayIdentity } from './auth';

/**
 * 客户端请求：参数里没有开头的 Credential。
 * 把 Store 契约里的方法参数逐个「去掉第一个 Credential」就得到它；
 * 不带 Credential 的方法（read / write / readdir / close）原样保留。
 */
type WithoutCredential<T> = T extends { name: infer N; args: infer A }
  ? A extends [Credential, ...infer Rest]
    ? { readonly name: N; readonly args: Rest }
    : T
  : never;

export type ClientCallRequest = WithoutCredential<StoreCallRequest>;

/**
 * gateway ↔ 客户端 的帧。与 kernel 的 StoreNetFrame 的区别：
 * - 握手包是完整的 GatewayIdentity（uid + token），由 gateway 校验并缓存；
 * - 后续 call 不带身份，gateway 从缓存里取 uid 生成 Credential 补进去。
 */
export type ClientFrame =
  | ({ readonly kind: 'hello' } & GatewayIdentity)
  | {
      readonly kind: 'call';
      readonly id: string;
      readonly request: ClientCallRequest;
    };

export type ServerFrame =
  | { readonly kind: 'welcome' }
  | { readonly kind: 'error'; readonly error: string }
  | { readonly kind: 'return'; readonly id: string; readonly result: StoreCallResult };
