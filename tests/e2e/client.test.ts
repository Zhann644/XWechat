import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startKernel } from '../helpers/kernel';
import { waitFor } from '../helpers/time';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

async function startGateway(
  socketPath: string,
): Promise<{ port: number; stop: () => void }> {
  let output = '';
  const child = spawn(process.execPath, ['dist/gateway.js'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      XWECHAT_SOCKET: socketPath,
      XWECHAT_GATEWAY_HOST: '127.0.0.1',
      XWECHAT_GATEWAY_PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    output += chunk;
  });

  await waitFor(
    () => /gateway listening on 127\.0\.0\.1:\d+/.test(output),
    'gateway listening',
  );
  const match = /gateway listening on 127\.0\.0\.1:(\d+)/.exec(output);
  assert.ok(match);
  return { port: Number(match[1]), stop: () => child.kill('SIGKILL') };
}

test('CLI：注册、登录、改昵称、改密码、列出账号', { timeout: 60000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-client-'));
  const socketPath = path.join(dir, 'kernel.sock');
  const dbPath = path.join(dir, 'accounts.db');

  const kernel = await startKernel(repoRoot, socketPath, dbPath);
  const gateway = await startGateway(socketPath);

  let output = '';
  const cli = spawn(process.execPath, ['dist/client.js'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      XWECHAT_GATEWAY_HOST: '127.0.0.1',
      XWECHAT_GATEWAY_PORT: String(gateway.port),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  cli.stdout.setEncoding('utf8');
  cli.stderr.setEncoding('utf8');
  cli.stdout.on('data', (chunk: string) => {
    output += chunk;
  });
  cli.stderr.on('data', (chunk: string) => {
    output += chunk;
  });

  t.after(() => {
    cli.kill('SIGKILL');
    gateway.stop();
    kernel.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const waitOutput = async (
    check: () => boolean,
    label: string,
  ): Promise<void> => {
    try {
      await waitFor(check, label, 10000);
    } catch {
      assert.fail(`cli output:\n${output}`);
    }
  };

  cli.stdin.write('register secret\n');
  await waitOutput(() => output.includes('registered uid='), 'register');

  const registered = /registered uid=(\S+)/.exec(output);
  assert.ok(registered);
  const uid = registered[1];
  assert.ok(uid);

  cli.stdin.write('whoami\n');
  await waitOutput(
    () => output.includes(`\nuid=${uid}\n`),
    'whoami',
  );

  cli.stdin.write('set nickname Alice\n');
  await waitOutput(() => output.includes('nickname updated'), 'set');

  cli.stdin.write('get nickname\n');
  await waitOutput(() => output.includes('nickname=Alice'), 'get');

  cli.stdin.write('ls\n');
  await waitOutput(() => output.includes('accounts: '), 'ls');

  const count = (needle: string): number => output.split(needle).length - 1;

  cli.stdin.write('logout\n');
  await waitOutput(() => count('logged out') >= 1, 'logout');

  cli.stdin.write(`login ${uid} secret\n`);
  await waitOutput(() => count('logged in uid=') >= 1, 'login');

  cli.stdin.write('passwd next\n');
  await waitOutput(() => output.includes('password updated'), 'passwd');

  cli.stdin.write('logout\n');
  await waitOutput(() => count('logged out') >= 2, 'logout again');

  cli.stdin.write(`login ${uid} next\n`);
  await waitOutput(() => count('logged in uid=') >= 2, 'login new password');

  cli.stdin.write('quit\n');
  cli.stdin.end();

  assert.match(output, new RegExp(`accounts: .*${uid}`));
  assert.equal(output.includes('error:'), false, output);
});
