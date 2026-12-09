import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(full));
    else if (entry.name.endsWith('.ts')) files.push(full);
  }
  return files;
}

test('web 客户端/静态服务不 import kernel 或 store 实现', () => {
  const forbidden = /from\s+['"](@kernel|@stores|@utils|@helpers|@matrix)/;
  for (const file of [
    ...sourceFiles(path.join(repoRoot, 'web/client')),
    ...sourceFiles(path.join(repoRoot, 'web/server')),
  ]) {
    const source = fs.readFileSync(file, 'utf8');
    assert.equal(
      forbidden.test(source),
      false,
      `${path.relative(repoRoot, file)} must not import kernel/store code`,
    );
  }
});

test('浏览器 token 只使用 sessionStorage，不使用 localStorage', () => {
  const app = fs.readFileSync(path.join(repoRoot, 'web/client/app.ts'), 'utf8');
  assert.match(app, /sessionStorage\.setItem/);
  assert.match(app, /sessionStorage\.removeItem/);
  assert.equal(/localStorage/.test(app), false);
  assert.match(app, /guestToken\(true\)/);
});

test('消息实时性使用 gateway watch 推送，不使用轮询/readEvent', () => {
  for (const file of sourceFiles(path.join(repoRoot, 'web/client'))) {
    const source = fs.readFileSync(file, 'utf8');
    assert.equal(
      /setInterval/.test(source),
      false,
      `${path.relative(repoRoot, file)} must not poll`,
    );
    assert.equal(
      /readEvent/.test(source),
      false,
      `${path.relative(repoRoot, file)} must not use removed readEvent`,
    );
  }
  const session = fs.readFileSync(
    path.join(repoRoot, 'web/client/chat-session.ts'),
    'utf8',
  );
  assert.match(session, /\.watch\(/);
  assert.match(session, /kind === 'created'/);
});

test('app.ts 引用的 DOM id 都存在于 index.html，且 id 不重复', () => {
  const html = fs.readFileSync(
    path.join(repoRoot, 'web/public/index.html'),
    'utf8',
  );
  const app = fs.readFileSync(path.join(repoRoot, 'web/client/app.ts'), 'utf8');

  const ids: string[] = [];
  for (const match of html.matchAll(/id="([^"]+)"/g)) {
    const id = match[1];
    if (id !== undefined) ids.push(id);
  }
  assert.equal(new Set(ids).size, ids.length, 'index.html has duplicate ids');

  const used = new Set<string>();
  const helper =
    /(?:\$|setText|setValue|input|select|textarea|show|setStatus|setBusy|onClick|onSubmit|clearNode)\('([^']+)'/g;
  for (const match of app.matchAll(helper)) {
    const id = match[1];
    if (id !== undefined) used.add(id);
  }

  for (const id of used)
    assert.ok(ids.includes(id), `app.ts references missing DOM id: ${id}`);
});
