import type {
  StoreCallRequest,
  StoreCallResult,
  StoreFd,
  WatchEvent,
} from '@kernel';
import type { Credential } from '@utils/cred';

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
 * 客户端只有一种帧：call。
 * - credential 可选：客户端可以先带游客 token，gateway 缓存后就可以省略；
 * - request 里不带 Credential，gateway 用 credential / 缓存的身份补进去。
 */
export type ClientFrame = {
  readonly kind: 'call';
  readonly id: string;
  readonly credential?: Credential;
  readonly request: ClientCallRequest;
};

export type ServerFrame =
  | { readonly kind: 'error'; readonly error: string }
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
