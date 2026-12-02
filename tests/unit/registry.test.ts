import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Credential,
  Kernel,
  Path,
  Registry,
  StoreHandle,
  StoreOptions,
  StorePath,
} from '@kernel';
import { RecordingStore } from '../helpers/stores';

function path(value: string): Path {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return parsed;
}

test('store 按前缀注册与卸载', () => {
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const store = new RecordingStore(registry, kernel, 'a');

  registry.register(path('/a'), store);
  assert.equal(registry.get(path('/a')), store);
  assert.equal(registry.list().size, 1);

  registry.unregister(path('/a'));
  assert.equal(registry.get(path('/a')), undefined);
});

test('根上的 store 是 master', () => {
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const master = new RecordingStore(registry, kernel, 'master');

  assert.equal(registry.getMaster(), undefined);
  registry.register(Path.root, master);
  assert.equal(registry.getMaster(), master);
});

test('fd 句柄注册、重复与注销', async () => {
  const registry = new Registry();
  const target = StorePath.of(path('/a/x'));

  const created = await StoreHandle.create(
    registry,
    'f',
    target,
    StoreOptions.readWrite,
    Credential.create('tester'),
  );
  assert.ok(created.ok);
  if (!created.ok) return;
  const handle = created.value;

  assert.equal(registry.getHandle(handle.fd), handle);
  assert.equal(registry.registerHandle(handle).ok, false);

  assert.equal(registry.unregisterHandle(handle.fd).ok, true);
  assert.equal(registry.unregisterHandle(handle.fd).ok, false);
});

test('卸载前缀只作废它名下的句柄', async () => {
  const registry = new Registry();

  const create = async (target: string) => {
    const created = await StoreHandle.create(
      registry,
      'f',
      StorePath.of(path(target)),
      StoreOptions.readWrite,
      Credential.create('tester'),
    );
    assert.ok(created.ok);
    if (!created.ok) assert.fail('handle create failed');
    return created.value;
  };

  const a1 = await create('/a/x');
  const a2 = await create('/a/y');
  // 段不相等，不能被 /a 的卸载连带作废。
  const ab = await create('/ab/x');

  assert.equal(registry.dropHandles(path('/a')), 2);
  assert.equal(registry.getHandle(a1.fd), undefined);
  assert.equal(registry.getHandle(a2.fd), undefined);
  assert.equal(registry.getHandle(ab.fd), ab);

  assert.equal(registry.dropHandles(Path.root), 1);
  assert.equal(registry.getHandle(ab.fd), undefined);
});
