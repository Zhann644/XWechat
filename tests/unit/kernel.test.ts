import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Credential, Kernel, Path, Registry, StorePath } from '@kernel';
import type { StoreCallRequest, StoreStat } from '@kernel';
import { RecordingStore } from '../helpers/stores';

const cred = Credential.create('u');

test('commit 等待在途 request', async () => {
  const kernel = new Kernel(new Registry());
  const order: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const request = kernel.request(async () => {
    order.push('request:start');
    await gate;
    order.push('request:end');
  });
  const commit = kernel.commit(() => {
    order.push('commit');
  });

  release();
  await Promise.all([request, commit]);
  assert.deepEqual(order, ['request:start', 'request:end', 'commit']);
});

test('commit 之后发的 request 排在它后面', async () => {
  const kernel = new Kernel(new Registry());
  const order: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const commit = kernel.commit(async () => {
    order.push('commit:start');
    await gate;
    order.push('commit:end');
  });
  const request = kernel.request(() => {
    order.push('request');
  });

  release();
  await Promise.all([commit, request]);
  assert.deepEqual(order, ['commit:start', 'commit:end', 'request']);
});

test('多个 commit 串行', async () => {
  const kernel = new Kernel(new Registry());
  const order: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const first = kernel.commit(async () => {
    order.push('first:start');
    await gate;
    order.push('first:end');
  });
  const second = kernel.commit(() => {
    order.push('second');
  });

  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first:start', 'first:end', 'second']);
});

test('invoke 没有 master 时拒绝', async () => {
  const kernel = new Kernel(new Registry());
  const result = await kernel.invoke({
    name: 'getattr',
    args: [cred, StorePath.of(Path.root)],
  });

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, 'master store not exists');
});

test('invoke 拒绝未实现的方法', async () => {
  const kernel = new Kernel(new Registry());
  kernel.registry.register(
    Path.root,
    new RecordingStore(kernel.registry, kernel, 'master'),
  );

  const request = { name: 'nope', args: [] } as unknown as StoreCallRequest;
  const result = await kernel.invoke(request);

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, 'store method not exists');
});

test('invoke 把业务结果原样放进 value', async () => {
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const master = new RecordingStore(registry, kernel, 'master');
  registry.register(Path.root, master);

  const result = await kernel.invoke({
    name: 'getattr',
    args: [cred, StorePath.of(Path.root)],
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.ok, true);
  if (!result.value.ok) return;

  const stat = result.value.value as StoreStat;
  assert.equal(stat.type, 'f');
  assert.equal(stat.size, 1);
  assert.deepEqual(master.calls, ['getattr:/']);
});
