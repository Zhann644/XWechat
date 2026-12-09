import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import nodePath from 'node:path';
import { DatabaseSync } from '@kernel/sqlite';
import {
  Bytes,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { Credential } from '@utils/cred';
import { Path } from '@utils/path';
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
      Bytes.from(`${fixture.actors.alice.uid}\0${fixture.actors.alice.token}`),
      WriteOptions.overwrite,
    );
    assert.ok(valid.ok);
    const invalid = await fixture.store.write(
      verify.value,
      Bytes.from(`${fixture.actors.alice.uid}\0not-a-token`),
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
        Bytes.from('secret'),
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
        Bytes.from('secret'),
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
      path(`/${group.gid}/messages/${group.mid}/body`),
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
      path(`/${group.gid}/messages/${group.mid}/body`),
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
      if (read.ok) inviteCode = Bytes.to(read.value);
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
      path(`/${group.gid}/messages/${group.mid}/body`),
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
        assert.equal(Bytes.to(row['body'] as Uint8Array), 'hello');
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

    const ownerRank = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/settings/roles/owner/rank`),
      StoreOptions.write,
    );
    assert.ok(ownerRank.ok);
    if (ownerRank.ok) {
      const locked = await fixture.store.write(
        ownerRank.value,
        Bytes.from('999'),
        WriteOptions.overwrite,
      );
      assert.equal(locked.ok, false);
      await fixture.store.close(ownerRank.value);
    }

    const permission = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/settings/roles/visitor/permissions/invites.manage`),
      StoreOptions.write,
    );
    assert.ok(permission.ok);
    if (permission.ok) {
      const written = await fixture.store.write(
        permission.value,
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await fixture.store.close(permission.value);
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
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      const read = await fixture.store.read(invites.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) code = Bytes.to(read.value);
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

test('消息 sender / createdAt 元数据', async () => {
  const fixture = await createGroupFixture();
  try {
    const group = fixture.groups.private;
    const readField = async (field: string): Promise<string | undefined> => {
      const fd = await fixture.store.open(
        fixture.actors.member,
        path(`/${group.gid}/messages/${group.mid}/${field}`),
        StoreOptions.read,
      );
      if (!fd.ok) return undefined;
      const read = await fixture.store.read(fd.value, ReadOptions.all);
      await fixture.store.close(fd.value);
      return read.ok ? Bytes.to(read.value) : undefined;
    };

    assert.equal(await readField('body'), 'hello');
    assert.equal(await readField('sender'), 'u-member');
    const createdAt = await readField('createdAt');
    assert.ok(createdAt !== undefined);
    if (createdAt !== undefined) {
      assert.equal(Number.isFinite(Number(createdAt)), true);
      assert.ok(Number(createdAt) > 0);
    }
  } finally {
    fixture.dispose();
  }
});

test('邀请过期后不能再兑换', async () => {
  const fixture = await createGroupFixture();
  try {
    const group = fixture.groups.public;
    const db = new DatabaseSync(nodePath.join(fixture.root, 'index.db'));
    try {
      db.prepare(
        'UPDATE invites SET expires_at = ? WHERE gid = ? AND code = ?',
      ).run(Date.now() - 1000, group.gid, group.invite);
    } finally {
      db.close();
    }

    const expired = await fixture.store.open(
      fixture.actors.outsider,
      path(`/${group.gid}/invites/${group.invite}`),
      StoreOptions.write,
    );
    assert.equal(expired.ok, false);
  } finally {
    fixture.dispose();
  }
});

test('申请通过后创建成员并删除申请', async () => {
  const fixture = await createGroupFixture();
  try {
    const group = fixture.groups.private;
    const review = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/applications/u-outsider`),
      StoreOptions.write,
    );
    assert.ok(review.ok);
    if (review.ok) {
      const written = await fixture.store.write(
        review.value,
        Bytes.from('approved'),
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await fixture.store.close(review.value);
    }

    const member = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/members/u-outsider`),
      StoreOptions.read,
    );
    assert.ok(member.ok);
    if (member.ok) {
      const read = await fixture.store.read(member.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), 'member');
      await fixture.store.close(member.value);
    }

    const application = await fixture.store.open(
      fixture.actors.owner,
      path(`/${group.gid}/applications/u-outsider`),
      StoreOptions.read,
    );
    assert.equal(application.ok, false);
  } finally {
    fixture.dispose();
  }
});
