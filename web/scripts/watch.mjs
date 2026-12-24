import { context } from 'esbuild';
import { buildOptions } from './esbuild-config.mjs';

const ctx = await context({
  ...buildOptions,
  logLevel: 'info',
});
await ctx.watch();
console.log('XWechat Web 代码监听中，修改 UI 后刷新浏览器即可。');
