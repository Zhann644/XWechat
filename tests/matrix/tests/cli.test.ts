import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startKernel } from '../../helpers/kernel';
import { waitFor } from '../../helpers/time';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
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

test('CLI：uxid 登录解析与 gxid 输入解析', { timeout: 60000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-matrix-cli-'));
  const socketPath = path.join(dir, 'kernel.sock');
  const dbPath = path.join(dir, 'accounts.db');
  const tokenFile = path.join(dir, 'token.json');

  const kernel = await startKernel(repoRoot, socketPath, dbPath);
  const gateway = await startGateway(socketPath);

  let output = '';
  const cli = spawn(
    process.execPath,
    ['dist/client.js', '--token-file', tokenFile],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        XWECHAT_GATEWAY_HOST: '127.0.0.1',
        XWECHAT_GATEWAY_PORT: String(gateway.port),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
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

  const waitForText = async (text: string, label: string): Promise<void> => {
    try {
      await waitFor(() => output.includes(text), label, 10000);
    } catch {
      assert.fail(`cli output:\n${output}`);
    }
    assert.equal(output.includes('error:'), false, output);
  };

  cli.stdin?.write('register secret\n');
  await waitForText('registered uid=', 'register');
  const uid = /registered uid=(\S+)/.exec(output)?.[1];
  assert.ok(uid);

  cli.stdin?.write('set uxid alice_uxid01\n');
  await waitForText('uxid updated', 'set uxid');

  cli.stdin?.write('logout\n');
  await waitForText('logged out', 'logout');

  cli.stdin?.write('login alice_uxid01 secret\n');
  await waitForText(`logged in uid=${uid}`, 'login by uxid');

  cli.stdin?.write('gcreate\n');
  await waitForText('group created gid=', 'gcreate');
  const gid = /group created gid=(\S+)/.exec(output)?.[1];
  assert.ok(gid);

  cli.stdin?.write(`ggxid ${gid} gxid_cli_abcdefgh\n`);
  await waitForText('gxid updated', 'ggxid');

  cli.stdin?.write('gname gxid_cli_abcdefgh G\n');
  await waitForText('name updated', 'gname by gxid');

  cli.stdin?.write('gget gxid_cli_abcdefgh name\n');
  await waitForText('name=G', 'gget by gxid');

  cli.stdin?.write('gdelete gxid_cli_abcdefgh\n');
  await waitForText('group deleted', 'gdelete by gxid');

  cli.stdin?.write('quit\n');
  cli.stdin?.end();
});
