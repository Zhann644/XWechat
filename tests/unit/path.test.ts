import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Path, Segment } from '@kernel/path';

test('root 是最短路径', () => {
  assert.equal(Path.root.toString(), '/');
  assert.equal(Path.root.key(), '');
  assert.equal(Path.root.isRoot, true);
  assert.equal(Path.root.length, 0);
});

test('Path.of 逐段校验', () => {
  const account = Path.of('account', 'alice');
  assert.ok(account);
  assert.equal(account.toString(), '/account/alice');
  assert.equal(Path.of(''), undefined);
  assert.equal(Path.of('.'), undefined);
  assert.equal(Path.of('..'), undefined);
  assert.equal(Path.of('a/b'), undefined);
});

test('Path.from 解析字符串', () => {
  const parsed = Path.from('/a/b');
  assert.ok(parsed);
  assert.equal(parsed.toString(), '/a/b');
  assert.equal(Path.from('/')?.isRoot, true);
  assert.equal(Path.from('a')?.toString(), '/a');
  // 尾随斜杠不合法（空段过不了校验）。
  assert.equal(Path.from('/a/'), undefined);
});

test('Path.from 对已有 Path 原样返回', () => {
  const path = Path.of('x');
  assert.ok(path);
  assert.equal(Path.from(path), path);
});

test('结构操作', () => {
  const path = Path.of('a', 'b', 'c');
  assert.ok(path);
  assert.equal(path.at(1), 'b');
  assert.equal(path.at(9), undefined);
  assert.equal(path.name, 'c');
  assert.equal(path.parent()?.toString(), '/a/b');
  assert.equal(Path.root.parent(), undefined);
  assert.equal(path.rest(1).toString(), '/b/c');
  assert.equal(path.rest(99).isRoot, true);

  const prefix = Path.of('a', 'b');
  assert.ok(prefix);
  assert.equal(path.startsWith(prefix), true);
  assert.equal(path.startsWith(Path.root), true);
  assert.equal(prefix.startsWith(path), false);

  assert.equal(path.join('d')?.toString(), '/a/b/c/d');
  assert.equal(path.join(Path.root)?.toString(), '/a/b/c');
  assert.equal(path.equals(path), true);
});

test('Segment 只在校验入口打标', () => {
  assert.equal(Segment.of('ok'), 'ok');
  assert.equal(Segment.of('a/b'), undefined);
  assert.equal(Segment.unsafe('a/b'), 'a/b');
});
