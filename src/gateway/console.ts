import process from 'node:process';
import * as readline from 'node:readline/promises';
import { ControlClient } from '@control/client';

const DEFAULT_SOCKET = '/tmp/xwechat-control.sock';

async function main(): Promise<number> {
  const socketPath =
    process.env['XWECHAT_CONTROL_SOCKET'] ?? DEFAULT_SOCKET;
  const client = await ControlClient.connect(socketPath);
  if (typeof client === 'string') {
    process.stderr.write(`cannot connect to control socket: ${client}\n`);
    return 2;
  }

  process.stdout.write(`kernel control: ${socketPath}\n`);
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'control> ',
  });
  rl.prompt();

  for await (const raw of rl) {
    const line = raw.trim();
    if (line === '') {
      rl.prompt();
      continue;
    }
    if (line === 'exit' || line === 'quit') break;
    if (line === 'help') {
      process.stdout.write('run <file>\nhelp\nexit\n');
      rl.prompt();
      continue;
    }
    if (!line.startsWith('run ')) {
      process.stdout.write('only: run <file>\n');
      rl.prompt();
      continue;
    }

    const file = line.slice(4).trim();
    if (file === '') {
      process.stdout.write('usage: run <file>\n');
      rl.prompt();
      continue;
    }
    const result = await client.run(file);
    process.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`);
    rl.prompt();
  }

  rl.close();
  client.close();
  return 0;
}

void main().then((code) => {
  process.exitCode = code;
});
