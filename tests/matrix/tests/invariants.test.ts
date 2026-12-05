import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import nodePath from 'node:path';
import { DatabaseSync } from '@kernel/sqlite';
import {
  Bytes,
  Bytes2JSON,
  Credential,
  JSON2Bytes,
  Path,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { createAccountFixture, createGroupFixture } from '@matrix/fixtures';

function path(value: string): StorePath {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return StorePath.of(parsed);
}

function messageFile(root: string, gid: string): string {
  const first = createHash('sha256').update(gid).digest().at(0);
  assert.ok(first !== undefined);
  const shard = first.toString(16).padStart(2, '0');
  return nodePath.join(root, shard, `${gid}.db`);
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

    const uidof = await fixture.store.open(
      fixture.actors.guest,
      path(`/uidof/${fixture.aliceUxid}`),
      StoreOptions.read,
    );
    assert.ok(uidof.ok);
    if (uidof.ok) {
      const read = await fixture.store.read(uidof.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), fixture.aliceUid);
      await fixture.store.close(uidof.value);
    }

    const uxidLogin = await fixture.store.open(
      Credential.create(fixture.aliceUxid, fixture.actors.loginAlice.token),
      path('/login'),
      StoreOptions.write,
    );
    assert.ok(uxidLogin.ok);
    if (uxidLogin.ok) {
      const written = await fixture.store.write(
        uxidLogin.value,
        JSON2Bytes({ password: 'secret' }),
        WriteOptions.overwrite,
      );
      assert.equal(written.ok, false);
      await fixture.store.close(uxidLogin.value);
    }

    const uidLogin = await fixture.store.open(
      Credential.create(fixture.aliceUid, fixture.actors.loginAlice.token),
      path('/login'),
      StoreOptions.write,
    );
    assert.ok(uidLogin.ok);
    if (uidLogin.ok) {
      const written = await fixture.store.write(
        uidLogin.value,
        JSON2Bytes({ password: 'secret' }),
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await fixture.store.close(uidLogin.value);
    }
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

    const directAdd = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/members/u-direct-add`),
      StoreOptions.write,
    );
    assert.equal(directAdd.ok, false);

    const join = await fixture.store.open(
      fixture.actors.outsider,
      path(`/${group.gid}/invites/${group.invite}`),
      StoreOptions.write,
    );
    assert.ok(join.ok);
    if (join.ok) {
      const first = await fixture.store.write(
        join.value,
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(first.ok);
      await fixture.store.close(join.value);
    }

    const again = await fixture.store.open(
      Credential.create('u-late'),
      path(`/${group.gid}/invites/${group.invite}`),
      StoreOptions.write,
    );
    assert.equal(again.ok, false);

    const gidof = await fixture.store.open(
      fixture.actors.owner,
      path(`/gidof/${group.gxid}`),
      StoreOptions.read,
    );
    assert.ok(gidof.ok);
    if (gidof.ok) {
      const read = await fixture.store.read(gidof.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), group.gid);
      await fixture.store.close(gidof.value);
    }

    const guestGidof = await fixture.store.open(
      fixture.actors.guest,
      path(`/gidof/${group.gxid}`),
      StoreOptions.read,
    );
    assert.ok(guestGidof.ok);
    if (guestGidof.ok) await fixture.store.close(guestGidof.value);

    const selfRemove = await fixture.store.unlink(
      fixture.actors.owner,
      path(`/${group.gid}/members/u-owner`),
    );
    assert.equal(selfRemove.ok, false);
    if (!selfRemove.ok) assert.equal(selfRemove.error, 'permission denied');

    const leave = await fixture.store.unlink(
      fixture.actors.member,
      path(`/${group.gid}/members/u-member`),
    );
    assert.ok(leave.ok);

    const beforeRejoin = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/messages/${group.mid}`),
      StoreOptions.read,
    );
    assert.ok(beforeRejoin.ok);
    if (beforeRejoin.ok) {
      const read = await fixture.store.read(
        beforeRejoin.value,
        ReadOptions.all,
      );
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), 'hello');
      await fixture.store.close(beforeRejoin.value);
    }

    const inviteOpen = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/invites`),
      StoreOptions.readWrite,
    );
    assert.ok(inviteOpen.ok);
    let inviteCode = '';
    if (inviteOpen.ok) {
      const written = await fixture.store.write(
        inviteOpen.value,
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      const read = await fixture.store.read(inviteOpen.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) {
        const data = Bytes2JSON<{ code: string }>(read.value);
        assert.ok(data);
        if (data) inviteCode = data.code;
      }
      await fixture.store.close(inviteOpen.value);
    }
    assert.notEqual(inviteCode, '');

    const rejoin = await fixture.store.open(
      fixture.actors.member,
      path(`/${group.gid}/invites/${inviteCode}`),
      StoreOptions.write,
    );
    assert.ok(rejoin.ok);
    if (rejoin.ok) {
      const written = await fixture.store.write(
        rejoin.value,
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await fixture.store.close(rejoin.value);
    }

    const afterRejoin = await fixture.store.open(
      fixture.actors.member,
      path(`/${group.gid}/messages/${group.mid}`),
      StoreOptions.read,
    );
    assert.ok(afterRejoin.ok);
    if (afterRejoin.ok) {
      const read = await fixture.store.read(afterRejoin.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), 'hello');
      await fixture.store.close(afterRejoin.value);
    }

    const db = new DatabaseSync(messageFile(fixture.root, group.gid));
    try {
      const row = db
        .prepare('SELECT sender, body FROM messages WHERE mid = ?')
        .get(group.mid) as Record<string, unknown> | undefined;
      assert.ok(row);
      if (row !== undefined) {
        assert.equal(String(row['sender']), 'u-member');
        assert.equal(String(row['body']), 'hello');
      }
    } finally {
      db.close();
    }
  } finally {
    fixture.dispose();
  }
});

test('visitor 可被授予 invites.manage 并自行兑换加入', async () => {
  const fixture = await createGroupFixture();
  try {
    const group = fixture.groups.private;

    const settings = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/settings`),
      StoreOptions.write,
    );
    assert.ok(settings.ok);
    if (settings.ok) {
      const locked = await fixture.store.write(
        settings.value,
        JSON2Bytes({
          roles: {
            owner: { rank: 1000, permissions: ['group.read'] },
          },
        }),
        WriteOptions.overwrite,
      );
      assert.equal(locked.ok, false);

      const written = await fixture.store.write(
        settings.value,
        JSON2Bytes({
          roles: {
            visitor: {
              rank: 0,
              permissions: [
                'group.read',
                'members.read',
                'applications.apply',
                'invites.manage',
              ],
            },
          },
        }),
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await fixture.store.close(settings.value);
    }

    const invites = await fixture.store.open(
      fixture.actors.outsider,
      path(`/${group.gid}/invites`),
      StoreOptions.readWrite,
    );
    assert.ok(invites.ok);
    let code = '';
    if (invites.ok) {
      const written = await fixture.store.write(
        invites.value,
        JSON2Bytes({}),
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      const read = await fixture.store.read(invites.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) {
        const data = Bytes2JSON<{ code: string }>(read.value);
        assert.ok(data);
        if (data) code = data.code;
      }
      await fixture.store.close(invites.value);
    }
    assert.notEqual(code, '');

    const redeem = await fixture.store.open(
      fixture.actors.outsider,
      path(`/${group.gid}/invites/${code}`),
      StoreOptions.write,
    );
    assert.ok(redeem.ok);
    if (redeem.ok) {
      const written = await fixture.store.write(
        redeem.value,
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await fixture.store.close(redeem.value);
    }

    const role = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/members/u-outsider`),
      StoreOptions.read,
    );
    assert.ok(role.ok);
    if (role.ok) {
      const read = await fixture.store.read(role.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), 'member');
      await fixture.store.close(role.value);
    }
  } finally {
    fixture.dispose();
  }
});
