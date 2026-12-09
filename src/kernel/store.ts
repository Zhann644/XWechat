import { Credential } from '@utils/cred';
import type { Registry } from '@std/registry';
import { Kernel } from './kernel';
import {
  Bytes,
  ReadDirOptions,
  ReadOptions,
  StoreStat,
  StoreFd,
  StoreOptions,
  StorePath,
  StoreResult,
  WatchOptions,
  WriteOptions,
} from './store-utils';

// ----- contract

/**
 * 存储契约。每个方法都必须异步：真正的 Store 背后是 SQL 或远程服务。
 * 数据一律是字节：文本由调用方自己编解码，二进制直接透传。
 * 路径一律是 StorePath：业务看 relative，路由层看 absolute。
 * 权限由各个 Store 按自己的业务规则判定（谁能碰哪些节点），路由层不管。
 */
export interface Store {
  readonly registry: Registry;
  readonly kernel: Kernel;

  open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>>;
  read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>>;
  write(
    fd: StoreFd,
    data: Bytes,
    options: WriteOptions,
  ): Promise<StoreResult<void>>;
  readdir(fd: StoreFd, options: ReadDirOptions): Promise<StoreResult<string[]>>;
  close(fd: StoreFd): Promise<StoreResult<void>>;
  watch(
    cred: Credential,
    path: StorePath,
    options: WatchOptions,
  ): Promise<StoreResult<StoreFd>>;

  rename(
    cred: Credential,
    from: StorePath,
    to: StorePath,
  ): Promise<StoreResult<void>>;
  unlink(cred: Credential, path: StorePath): Promise<StoreResult<void>>;
  getattr(cred: Credential, path: StorePath): Promise<StoreResult<StoreStat>>;
  mkdir(cred: Credential, path: StorePath): Promise<StoreResult<void>>;
  rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>>;
}
