import { FdTable } from '@std/fd';
import { MountStore } from '@std/mount';
import { accountDbPath, groupsDir } from './paths';

/**
 * 一个 stores 模块对应一个 fd 表和一个 MountStore。
 * host 通过 @stores/runtime 取到同一份实例。
 */
export const fd = new FdTable();
export const root = new MountStore(fd);

let accountDb = accountDbPath();
let groupsRoot = groupsDir();

export function configureStores(options: {
  readonly accountDb?: string;
  readonly groupsDir?: string;
}): void {
  accountDb = options.accountDb ?? accountDb;
  groupsRoot = options.groupsDir ?? groupsRoot;
}

export function storesConfig(): {
  readonly accountDb: string;
  readonly groupsDir: string;
} {
  return { accountDb, groupsDir: groupsRoot };
}
