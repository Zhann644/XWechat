import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });

const srcRoot = resolve('src');
const sharedRoot = resolve('..', 'src', 'shared');

/** 把 @/ 解析到 src/，保留 esbuild 的 TypeScript 扩展名解析。 */
const aliasPlugin = {
  name: 'xw-alias',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^@\// }, (args) => {
      return buildApi.resolve(`./${args.path.slice(2)}`, {
        kind: args.kind,
        resolveDir: srcRoot,
      });
    });
    buildApi.onResolve({ filter: /^@shared\// }, (args) => {
      return buildApi.resolve(`./${args.path.slice(8)}`, {
        kind: args.kind,
        resolveDir: sharedRoot,
      });
    });
  },
};

const common = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: true,
  legalComments: 'none',
  plugins: [aliasPlugin],
};

await build({
  ...common,
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
});
