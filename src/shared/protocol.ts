/**
 * 浏览器与后端共享的协议类型。
 *
 * 这里只能放纯类型；不要 import kernel、stores 或 Node API。
 * 运行时编解码（base64、WebSocket）由各自环境实现。
 */

export type Credential = {
  readonly uid: string;
  readonly token: string;
};

export type StoreFd = string;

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

export type StoreResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: StoreError };

export type StoreCallError =
  | 'call failed'
  | 'master store not exists'
  | 'store method not exists';

export type StoreCallResult =
  | { readonly ok: true; readonly value: StoreResult<unknown> }
  | { readonly ok: false; readonly error: StoreCallError };

export type WireBytes = {
  readonly data: string;
  readonly __bytes: 'Bytes';
};

export type WatchEventKind = 'created' | 'updated' | 'deleted' | 'renamed';

export type WatchEvent = {
  readonly kind: WatchEventKind;
  readonly path: string;
  readonly from?: string;
  readonly at: number;
  readonly seq: number;
};

/** 客户端通过 gateway 发送的调用帧；request 形状由客户端层约束。 */
export type ClientFrame<Request = unknown> = {
  readonly kind: 'call';
  readonly id: string;
  readonly credential?: Credential;
  readonly request: Request;
};

/** gateway 返回的帧；result 形状由 gateway 层约束。 */
export type ServerFrame<Reply = StoreCallResult> =
  | { readonly kind: 'error'; readonly error: string }
  | {
      readonly kind: 'return';
      readonly id: string;
      readonly result: Reply;
    }
  | {
      readonly kind: 'event';
      readonly watch: StoreFd;
      readonly event: WatchEvent;
    };
