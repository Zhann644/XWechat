import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Bytes,
  Credential,
  Kernel,
  Path,
  ReadDirOptions,
  ReadOptions,
  Registry,
  StoreOptions,
  StorePath,
} from '@kernel';
import { FsStore } from '../../src/stores/fs';
import { RecordingStore } from '../helpers/stores';

const cred = Credential.create('u');

function path(value: string): Path {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return parsed;
}

function setup() {
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const fs = new FsStore(registry, kernel);
  registry.register(Path.root, fs);
  return { registry, kernel, fs };
}

test('最长前缀匹配把调用交给更深的 store', async () => {
  const { registry, kernel, fs } = setup();
  const a = new RecordingStore(registry, kernel, 'a');
  const ab = new RecordingStore(registry, kernel, 'ab');
  registry.register(path('/a'), a);
  registry.register(path('/a/b'), ab);

  const opened = await fs.open(
    cred,
    StorePath.of(path('/a/b/x')),
    StoreOptions.read,
  );
  assert.ok(opened.ok);
  if (!opened.ok) return;
  assert.deepEqual(ab.calls, ['open:/x']);
  assert.deepEqual(a.calls, []);

  const read = await fs.read(opened.value, ReadOptions.all);
  assert.ok(read.ok);
  assert.deepEqual(ab.calls, ['open:/x', 'read:/x']);
  if (read.ok) assert.equal(Bytes.to(read.value), 'ab');
});

test('挂载点本身交给它自己的 store', async () => {
  const { registry, kernel, fs } = setup();
  const a = new RecordingStore(registry, kernel, 'a');
  registry.register(path('/a'), a);

  const stat = await fs.getattr(cred, StorePath.of(path('/a')));
  assert.ok(stat.ok);
  assert.deepEqual(a.calls, ['getattr:/']);
});

test('没挂 store 的祖先合成为目录', async () => {
  const { registry, kernel, fs } = setup();
  registry.register(path('/x/y'), new RecordingStore(registry, kernel, 'deep'));

  const stat = await fs.getattr(cred, StorePath.of(path('/x')));
  assert.ok(stat.ok);
  if (stat.ok) assert.equal(stat.value.type, 'd');

  const opened = await fs.open(
    cred,
    StorePath.of(path('/x')),
    StoreOptions.read,
  );
  assert.ok(opened.ok);
  if (!opened.ok) return;

  const listed = await fs.readdir(opened.value, ReadDirOptions.all);
  assert.ok(listed.ok);
  if (listed.ok) assert.deepEqual(listed.value, ['y']);

  const missing = await fs.getattr(cred, StorePath.of(path('/nope')));
  assert.equal(missing.ok, false);
});

test('合成目录不能写', async () => {
  const { registry, kernel, fs } = setup();
  registry.register(path('/x/y'), new RecordingStore(registry, kernel, 'deep'));

  const opened = await fs.open(
    cred,
    StorePath.of(path('/x')),
    StoreOptions.readWrite,
  );
  assert.equal(opened.ok, false);
  if (!opened.ok) assert.equal(opened.error, 'is a directory');
});

test('根目录列出挂载点', async () => {
  const { registry, kernel, fs } = setup();
  registry.register(path('/a'), new RecordingStore(registry, kernel, 'a'));
  registry.register(path('/x/y'), new RecordingStore(registry, kernel, 'deep'));

  const opened = await fs.open(
    cred,
    StorePath.of(Path.root),
    StoreOptions.read,
  );
  assert.ok(opened.ok);
  if (!opened.ok) return;

  const listed = await fs.readdir(opened.value, ReadDirOptions.all);
  assert.ok(listed.ok);
  if (listed.ok) assert.deepEqual(listed.value, ['a', 'x']);
});

test('跨挂载点 rename 被拒绝', async () => {
  const { registry, kernel, fs } = setup();
  registry.register(path('/a'), new RecordingStore(registry, kernel, 'a'));
  registry.register(path('/b'), new RecordingStore(registry, kernel, 'b'));

  const result = await fs.rename(
    cred,
    StorePath.of(path('/a/x')),
    StorePath.of(path('/b/x')),
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, 'invalid argument');
});
