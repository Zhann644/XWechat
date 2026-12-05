import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeAccount, probeGroup } from './core/driver';

const here = path.dirname(fileURLToPath(import.meta.url));
const reports = path.join(here, '.generated');
fs.mkdirSync(reports, { recursive: true });

const account = await probeAccount();
fs.writeFileSync(
  path.join(reports, 'account.json'),
  `${JSON.stringify({ store: 'account', results: account }, undefined, 2)}\n`,
);

const group = await probeGroup();
fs.writeFileSync(
  path.join(reports, 'group.json'),
  `${JSON.stringify({ store: 'group', results: group }, undefined, 2)}\n`,
);

process.stdout.write(
  `account cases: ${Object.keys(account).length}\n` +
    `group cases: ${Object.keys(group).length}\n`,
);
