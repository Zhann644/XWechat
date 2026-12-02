import { getBuiltinModule } from 'node:process';
import type * as Sqlite from 'node:sqlite';

/**
 * store 在 vm 里加载，不能直接 import 'node:sqlite'：
 * esbuild 会把 node: 前缀归一成裸名 'sqlite'，Node 原生加载器找不到。
 * 用 getBuiltinModule 拿运行时内置模块，既能过打包，也能给 vm 提供 external。
 */
const sqlite = getBuiltinModule('node:sqlite') as typeof Sqlite;

export type DatabaseSync = InstanceType<typeof sqlite.DatabaseSync>;
export const DatabaseSync = sqlite.DatabaseSync;
