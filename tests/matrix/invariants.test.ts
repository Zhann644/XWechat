import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Bytes,
  Credential,
  JSON2Bytes,
  Path,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { createAccountFixture, createGroupFixture } from './fixtures';

function path(value: string): StorePath {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return StorePath.of(parsed);
}

test('account 内容与 verify 行为', async () => {
  const fixture = await createAccountFixture();
  try {
    const nickname = path(`/${fixture.aliceUid}/nickname`);
    const fd = await fixture.store.open(
      fixture.actors.alice,
      nickname,
      StoreOptions.readWrite,
    );
    assert.ok(fd.ok);
    if (!fd.ok) return;
    assert.ok(
      (
        await fixture.store.write(
          fd.value,
          Bytes.from('Alice'),
          WriteOptions.overwrite,
        )
      ).ok,
    );
    const read = await fixture.store.read(fd.value, ReadOptions.all);
    assert.ok(read.ok);
    if (!read.ok) return;
    assert.equal(Bytes.to(read.value), 'Alice');
    await fixture.store.close(fd.value);

    const guest = await fixture.store.open(
      fixture.actors.guest,
      nickname,
      StoreOptions.read,
    );
    assert.ok(guest.ok);
    if (!guest.ok) return;
    const guestRead = await fixture.store.read(guest.value, ReadOptions.all);
    assert.ok(guestRead.ok);
    if (guestRead.ok) assert.equal(Bytes.to(guestRead.value), 'Alice');
    await fixture.store.close(guest.value);

    const verify = await fixture.store.open(
      fixture.actors.gateway,
      path('/verify'),
      StoreOptions.write,
    );
    assert.ok(verify.ok);
    if (!verify.ok) return;
    const valid = await fixture.store.write(
      verify.value,
      JSON2Bytes({
        uid: fixture.actors.alice.uid,
        token: fixture.actors.alice.token,
      }),
      WriteOptions.overwrite,
    );
    assert.ok(valid.ok);
    const invalid = await fixture.store.write(
      verify.value,
      JSON2Bytes({
        uid: fixture.actors.alice.uid,
        token: 'not-a-token',
      }),
      WriteOptions.overwrite,
    );
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error, 'invalid argument');
    await fixture.store.close(verify.value);
  } finally {
    fixture.dispose();
  }
});

test('group 消息内容、目录 read 与邀请码单次使用', async () => {
  const fixture = await createGroupFixture();
  try {
    const group = fixture.groups.private;
    const name = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/name`),
      StoreOptions.read,
    );
    assert.ok(name.ok);
    if (name.ok) {
      const read = await fixture.store.read(name.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), 'G-private');
      await fixture.store.close(name.value);
    }

    const message = await fixture.store.open(
      fixture.actors.member,
      path(`/${group.gid}/messages/${group.mid}`),
      StoreOptions.read,
    );
    assert.ok(message.ok);
    if (message.ok) {
      const read = await fixture.store.read(message.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), 'hello');
      await fixture.store.close(message.value);
    }

    const members = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/members`),
      StoreOptions.read,
    );
    assert.ok(members.ok);
    if (members.ok) {
      const read = await fixture.store.read(members.value, ReadOptions.all);
      assert.equal(read.ok, false);
      if (!read.ok) assert.equal(read.error, 'is a directory');
      await fixture.store.close(members.value);
    }

    const join = await fixture.store.open(
      fixture.actors.outsider,
      path(`/${group.gid}/join`),
      StoreOptions.write,
    );
    assert.ok(join.ok);
    if (join.ok) {
      const first = await fixture.store.write(
        join.value,
        JSON2Bytes({ code: group.invite }),
        WriteOptions.overwrite,
      );
      assert.ok(first.ok);
      await fixture.store.close(join.value);
    }

    const again = await fixture.store.open(
      Credential.create('u-late'),
      path(`/${group.gid}/join`),
      StoreOptions.write,
    );
    assert.ok(again.ok);
    if (again.ok) {
      const second = await fixture.store.write(
        again.value,
        JSON2Bytes({ code: group.invite }),
        WriteOptions.overwrite,
      );
      assert.equal(second.ok, false);
      await fixture.store.close(again.value);
    }
  } finally {
    fixture.dispose();
  }
});
