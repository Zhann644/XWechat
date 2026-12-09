import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Bytes,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { Credential } from '@utils/cred';
import { Path } from '@utils/path';
import { createAccountFixture } from '@matrix/fixtures';

function path(value: string): StorePath {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return StorePath.of(parsed);
}

test('account token/continue 使用新协议', async () => {
  const fixture = await createAccountFixture();
  try {
    const tokenFd = await fixture.store.open(
      Credential.create(''),
      path('/token'),
      StoreOptions.read,
    );
    assert.ok(tokenFd.ok);
    if (!tokenFd.ok) return;
    const tokenRead = await fixture.store.read(tokenFd.value, ReadOptions.all);
    assert.ok(tokenRead.ok);
    if (tokenRead.ok) {
      const token = Bytes.to(tokenRead.value);
      assert.notEqual(token, '');
      assert.equal(token.startsWith('{'), false);
    }
    await fixture.store.close(tokenFd.value);

    const parent = await fixture.store.open(
      fixture.actors.alice,
      path('/continue'),
      StoreOptions.readWrite,
    );
    assert.ok(parent.ok);
    if (!parent.ok) return;
    const renewed = await fixture.store.write(
      parent.value,
      Bytes.empty,
      WriteOptions.overwrite,
    );
    assert.ok(renewed.ok);
    await fixture.store.close(parent.value);

    const uid = await fixture.store.open(
      fixture.actors.alice,
      path('/continue/uid'),
      StoreOptions.read,
    );
    assert.ok(uid.ok);
    if (uid.ok) {
      const read = await fixture.store.read(uid.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), fixture.aliceUid);
      await fixture.store.close(uid.value);
    }

    const token = await fixture.store.open(
      fixture.actors.alice,
      path('/continue/token'),
      StoreOptions.read,
    );
    assert.ok(token.ok);
    if (token.ok) {
      const read = await fixture.store.read(token.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok)
        assert.equal(Bytes.to(read.value), fixture.actors.alice.token);
      await fixture.store.close(token.value);
    }
    const uxid = await fixture.store.open(
      fixture.actors.alice,
      path(`/${fixture.aliceUid}/uxid`),
      StoreOptions.read,
    );
    assert.ok(uxid.ok);
    if (uxid.ok) {
      const read = await fixture.store.read(uxid.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), fixture.aliceUxid);
      await fixture.store.close(uxid.value);
    }

    const fields = await fixture.store.open(
      fixture.actors.alice,
      path(`/${fixture.aliceUid}`),
      StoreOptions.read,
    );
    assert.ok(fields.ok);
    if (fields.ok) {
      const read = await fixture.store.readdir(fields.value, {
        offset: 0,
        limit: 100,
      });
      assert.ok(read.ok);
      if (read.ok) {
        assert.deepEqual(read.value, ['nickname', 'email']);
        assert.equal(read.value.includes('uxid'), false);
      }
      await fixture.store.close(fields.value);
    }
  } finally {
    fixture.dispose();
  }
});
