import path from 'node:path';
import { env } from 'node:process';

/**
 * 默认数据布局：
 *
 *   data/
 *     accounts.db
 *     groups/
 *       index.db
 *       00/<gid>.db
 *
 * 三个环境变量都可以单独覆盖，相对路径按进程 cwd 解析。
 */

const DEFAULT_DATA_DIR = 'data';

export function dataDir(): string {
  return env['XWECHAT_DATA_DIR'] ?? DEFAULT_DATA_DIR;
}

export function accountDbPath(): string {
  return env['XWECHAT_DB'] ?? path.join(dataDir(), 'accounts.db');
}

export function groupsDir(): string {
  return env['XWECHAT_GROUPS_DIR'] ?? path.join(dataDir(), 'groups');
}
