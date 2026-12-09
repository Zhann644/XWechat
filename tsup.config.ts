// tsup.config.ts
import { defineConfig, type Options } from 'tsup';

/** 可执行入口：kernel 服务端、gateway WebSocket 网关、Web 静态服务。 */
const hostEntry = {
  kernel: 'src/host/main.ts',
  gateway: 'src/gateway/index.ts',
  'gateway-console': 'src/gateway/console.ts',
  web: 'web/server/main.ts',
};
const storesEntry = { stores: 'src/stores/index.ts' };

/**
 * stores 由 vm 里的模块图（src/utils/module-graph.ts）加载，
 * 必须保持 external：这样它在 vm 里拿到的是**宿主那一份** @kernel，
 * 类和单例都同一个，instanceof / 共享 Map 才成立。
 */
const STORES_EXTERNALS = [
  '@kernel',
  '@kernel/sqlite',
  '@stores/runtime',
  'ulid',
];

function build(
  entry: Record<string, string>,
  clean: boolean,
  external: string[],
): Options {
  return {
    // 对象格式：键为输出路径（不含扩展名），值为源码入口
    entry,
    format: ['esm'],
    clean, // 每次构建前清空 dist
    splitting: true, // 提取多个入口的公共依赖
    treeshake: true,
    external,
  };
}

export default defineConfig(() => {
  const entryName = process.env.BUILD_ENTRY || 'all';

  switch (entryName) {
    case 'all':
      // 两组入口的 external 不同，串行构建；只有第一次清空 dist。
      return [
        build(hostEntry, true, []),
        build(storesEntry, false, STORES_EXTERNALS),
      ];
    case 'kernel':
    case 'gateway':
    case 'gateway-console':
    case 'web':
      // 输出名跟入口走，产物保持 dist/<入口>.js。
      return build({ [entryName]: hostEntry[entryName] }, false, []);
    case 'stores':
      return build(storesEntry, false, STORES_EXTERNALS);
    default:
      console.error(`invalid entry name: ${entryName}`);
      process.exit(1);
  }
});
