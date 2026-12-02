import readline from 'node:readline';
import { IOEmitter } from '@utils/io-emitter';

function formatLog(prefix: string, msg: string): string {
  return msg
    .split('\n')
    .map((line) => `${prefix} ${line}\n`)
    .join('');
}

let resultBeginDate = 0;
let resultState: 'begin' | 'end' = 'end';

export function initLogger(
  logger: IOEmitter,
  handleCommand: (cmd: string, args: string[]) => Promise<void>,
) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '> ',
  });

  rl.prompt();

  rl.on('SIGINT', () => {
    process.exit(0);
  });

  let inputChain: Promise<void> = Promise.resolve();
  rl.on('line', (line) => {
    inputChain = inputChain.then(() =>
      handleInput(logger, line, handleCommand),
    );
  });

  logger.on('log', (kind, msg) => {
    switch (kind) {
      case 'fatal':
        drawLog(rl, console.error, formatLog(`[fatal] [${Date.now()}]`, msg));
        process.exit(1);
        break;
      case 'warn':
        drawLog(
          rl,
          console.warn,
          formatLog(`[warn] [${Date.now()}]`, `${msg}`),
        );
        break;
      case 'info':
        drawLog(
          rl,
          console.info,
          formatLog(`[info] [${Date.now()}]`, `${msg}`),
        );
        break;
    }
  });
  logger.on('result', (kind, msg) => {
    switch (kind) {
      case 'fatal':
        drawLog(rl, console.error, formatLog(`[result] [fatal]`, `${msg}`));
        break;
      case 'warn':
        drawLog(rl, console.warn, formatLog(`[result] [warn]`, `${msg}`));
        break;
      case 'info':
        drawLog(rl, console.info, formatLog(`[result] [info]`, `${msg}`));
        break;
    }
  });
  logger.on('resultBegin', (date) => {
    if (resultState === 'begin') {
      logger.emit('log', 'fatal', 'resultBegin called twice');
    }
    resultBeginDate = date;
    resultState = 'begin';

    drawLog(rl, console.info, '');
  });
  logger.on('resultEnd', (date) => {
    if (resultState === 'end') {
      logger.emit('log', 'fatal', 'resultEnd called twice');
    }
    const time = date - resultBeginDate;
    resultBeginDate = 0;
    resultState = 'end';

    drawLog(rl, console.info, `[result] [finish] use ${time}ms`);
    drawLog(rl, console.info, '');
  });
}

function drawLog(
  rl: readline.Interface,
  logger: (...args: unknown[]) => void,
  ...args: unknown[]
) {
  if (!rl) {
    logger(...args);
    return;
  }
  readline.cursorTo(process.stdout, 0);
  readline.clearLine(process.stdout, 0);
  logger(...args);
  rl.prompt(true);
}

async function handleInput(
  logger: IOEmitter,
  input: string,
  handleCommand: (cmd: string, args: string[]) => Promise<void>,
) {
  const [cmd, ...args] = input.trim().split(/\s+/);
  if (cmd === undefined || cmd === '') return;

  logger.emit('resultBegin', Date.now());
  await handleCommand(cmd, args);
  logger.emit('resultEnd', Date.now());
}
