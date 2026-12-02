import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Bytes,
  Credential,
  Kernel,
  Path,
  ReadOptions,
  Registry,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { AccountStore } from '../../src/stores/account';

const alice = Credential.create('alice');
const bob = Credential.create('bob');

function path(value: string): Path {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return parsed;
}

function setup() {
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const store = new AccountStore(registry, kernel);
  return { registry, kernel, store };
}

test('只在根目录下建账号', async () => {
  const { store } = setup();

  assert.equal((await store.mkdir(alice, StorePath.of(path('/alice')))).ok, true);
  assert.equal((await store.mkdir(bob, StorePath.of(path('/bob')))).ok, true);

  const duplicate = await store.mkdir(alice, StorePath.of(path('/alice')));
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.error, 'already exists');

  const nested = await store.mkdir(alice, StorePath.of(path('/alice/extra')));
  assert.equal(nested.ok, false);
  if (!nested.ok) assert.equal(nested.error, 'permission denied');

  const root = await store.open(
    alice,
    StorePath.of(Path.root),
    StoreOptions.read,
  );
  assert.ok(root.ok);
  if (!root.ok) return;

  const names = await store.readdir(root.value);
  assert.ok(names.ok);
  if (names.ok) assert.deepEqual(names.value, ['alice', 'bob']);
});

test('公开字段可读，私密字段只有本人可读', async () => {
  const { store } = setup();
  await store.mkdir(alice, StorePath.of(path('/alice')));

  const nickname = await store.open(
    alice,
    StorePath.of(path('/alice/nickname')),
    StoreOptions.readWrite,
  );
  assert.ok(nickname.ok);
  if (!nickname.ok) return;

  const written = await store.write(
    nickname.value,
    Bytes.from('Alice'),
    WriteOptions.overwrite,
  );
  assert.equal(written.ok, true);

  const read = await store.read(nickname.value, ReadOptions.all);
  assert.ok(read.ok);
  if (read.ok) assert.equal(Bytes.to(read.value), 'Alice');

  const stat = await store.getattr(
    alice,
    StorePath.of(path('/alice/nickname')),
  );
  assert.ok(stat.ok);
  if (stat.ok) assert.equal(stat.value.size, 5);

  const bobNickname = await store.open(
    bob,
    StorePath.of(path('/alice/nickname')),
    StoreOptions.read,
  );
  assert.ok(bobNickname.ok);

  const bobEmail = await store.open(
    bob,
    StorePath.of(path('/alice/selfspace/email')),
    StoreOptions.read,
  );
  assert.equal(bobEmail.ok, false);
  if (!bobEmail.ok) assert.equal(bobEmail.error, 'permission denied');

  const aliceEmail = await store.open(
    alice,
    StorePath.of(path('/alice/selfspace/email')),
    StoreOptions.read,
  );
  assert.ok(aliceEmail.ok);

  const bobSpace = await store.open(
    bob,
    StorePath.of(path('/alice/selfspace')),
    StoreOptions.read,
  );
  assert.equal(bobSpace.ok, false);
});

test('只读句柄不能写', async () => {
  const { store } = setup();
  await store.mkdir(alice, StorePath.of(path('/alice')));

  const readOnly = await store.open(
    alice,
    StorePath.of(path('/alice/nickname')),
    StoreOptions.read,
  );
  assert.ok(readOnly.ok);
  if (!readOnly.ok) return;

  const denied = await store.write(
    readOnly.value,
    Bytes.from('x'),
    WriteOptions.overwrite,
  );
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error, 'permission denied');
});

test('只有本人能删账号或改名', async () => {
  const { store } = setup();
  await store.mkdir(alice, StorePath.of(path('/alice')));
  await store.mkdir(bob, StorePath.of(path('/bob')));

  const bobDelete = await store.rmdir(bob, StorePath.of(path('/alice')));
  assert.equal(bobDelete.ok, false);
  if (!bobDelete.ok) assert.equal(bobDelete.error, 'permission denied');

  const bobRename = await store.rename(
    bob,
    StorePath.of(path('/alice')),
    StorePath.of(path('/alice2')),
  );
  assert.equal(bobRename.ok, false);

  const rename = await store.rename(
    alice,
    StorePath.of(path('/alice')),
    StorePath.of(path('/alice2')),
  );
  assert.equal(rename.ok, true);

  assert.equal(
    (
      await store.open(
        alice,
        StorePath.of(path('/alice/nickname')),
        StoreOptions.read,
      )
    ).ok,
    false,
  );
  assert.equal(
    (
      await store.open(
        alice,
        StorePath.of(path('/alice2/nickname')),
        StoreOptions.read,
      )
    ).ok,
    true,
  );

  const unlink = await store.unlink(
    alice,
    StorePath.of(path('/alice2/nickname')),
  );
  assert.equal(unlink.ok, false);

  // 改名换了 uid，凭证也要换成新的 uid 才能继续操作这个账号。
  const alice2 = Credential.create('alice2');
  assert.equal(
    (await store.rmdir(alice2, StorePath.of(path('/alice2')))).ok,
    true,
  );
  assert.equal(
    (
      await store.open(
        alice2,
        StorePath.of(path('/alice2/nickname')),
        StoreOptions.read,
      )
    ).ok,
    false,
  );
});
