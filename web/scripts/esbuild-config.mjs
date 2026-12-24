import { resolve } from 'node:path';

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

export const buildOptions = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: true,
  legalComments: 'none',
  plugins: [aliasPlugin],
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
};
