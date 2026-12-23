import { rmSync } from 'node:fs';
import { build } from 'esbuild';
import { buildOptions } from './esbuild-config.mjs';

rmSync('dist', { recursive: true, force: true });
await build(buildOptions);
