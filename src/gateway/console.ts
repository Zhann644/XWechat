import process from 'node:process';
import * as readline from 'node:readline/promises';
import { ControlClient } from '@control/client';

const DEFAULT_SOCKET = '/tmp/xwechat-control.sock';

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

async function main(): Promise<number> {
  const socketPath =
    argValue('--control-socket') ??
    process.env['XWECHAT_CONTROL_SOCKET'] ??
    DEFAULT_SOCKET;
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
  const interactive = process.stdin.isTTY === true;
  const prompt = (): void => {
    if (interactive) rl.prompt();
  };
  prompt();

  for await (const raw of rl) {
    const line = raw.trim();
    if (line === '') {
      prompt();
      continue;
    }
    if (line === 'exit' || line === 'quit') break;
    if (line === 'help') {
      process.stdout.write('run <file>\nhelp\nexit\n');
      prompt();
      continue;
    }
    if (!line.startsWith('run ')) {
      process.stdout.write('only: run <file>\n');
      prompt();
      continue;
    }

    const file = line.slice(4).trim();
    if (file === '') {
      process.stdout.write('usage: run <file>\n');
      prompt();
      continue;
    }
    const result = await client.run(file);
    process.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`);
    prompt();
  }

  rl.close();
  client.close();
  return 0;
}

void main().then((code) => {
  process.exitCode = code;
});
