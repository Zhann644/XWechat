import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  env: process.env,
  stdio: 'inherit',
});
const watch = spawn(process.execPath, ['scripts/watch.mjs'], {
  env: process.env,
  stdio: 'inherit',
});

let stopping = false;

function stop(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  server.kill(signal);
  watch.kill(signal);
}

server.on('exit', (code) => {
  if (stopping) return;
  stopping = true;
  watch.kill('SIGTERM');
  process.exitCode = code ?? 0;
});
watch.on('exit', (code) => {
  if (stopping) return;
  stopping = true;
  server.kill('SIGTERM');
  process.exitCode = code ?? 0;
});
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
