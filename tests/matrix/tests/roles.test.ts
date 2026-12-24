import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  Bytes,
  ReadDirOptions,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { Path } from '@utils/path';
import type { Credential } from '@utils/cred';
import type { GroupStore } from '@stores/group';
import { createGroupFixture } from '@matrix/fixtures';

function path(value: string): StorePath {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return StorePath.of(parsed);
}

async function writeText(
  store: GroupStore,
  credential: Credential,
  value: string,
  text: string,
): Promise<void> {
  const opened = await store.open(credential, path(value), StoreOptions.write);
  assert.ok(opened.ok);
  if (!opened.ok) return;
  const written = await store.write(
    opened.value,
    Bytes.from(text),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  assert.ok(written.ok);
}

async function writeEmpty(
  store: GroupStore,
  credential: Credential,
  value: string,
): Promise<void> {
  await writeText(store, credential, value, '');
}

async function readText(
  store: GroupStore,
  credential: Credential,
  value: string,
): Promise<string> {
  const opened = await store.open(credential, path(value), StoreOptions.read);
  assert.ok(opened.ok);
  if (!opened.ok) return '';
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  assert.ok(read.ok);
  return read.ok ? Bytes.to(read.value) : '';
}

async function readDir(
  store: GroupStore,
  credential: Credential,
  value: string,
): Promise<string[]> {
  const opened = await store.open(credential, path(value), StoreOptions.read);
  assert.ok(opened.ok);
  if (!opened.ok) return [];
  const read = await store.readdir(opened.value, ReadDirOptions.all);
  await store.close(opened.value);
  assert.ok(read.ok);
  return read.ok ? read.value : [];
}

test('角色可以 rename，并同步成员引用', async () => {
  const fixture = await createGroupFixture();
  try {
    const { store, actors } = fixture;
    const gid = fixture.groups.private.gid;
    const base = `/${gid}/settings/roles`;

    await writeText(store, actors.owner, `${base}/custom/rank`, '50');
    await writeEmpty(
      store,
      actors.owner,
      `${base}/custom/permissions/invites.manage`,
    );
    await writeText(store, actors.owner, `/${gid}/members/u-member`, 'custom');
    assert.equal(
      await readText(store, actors.owner, `/${gid}/members/u-member`),
      'custom',
    );

    const renamed = await store.rename(
      actors.owner,
      path(`${base}/custom`),
      path(`${base}/renamed`),
    );
    assert.ok(renamed.ok);

    assert.deepEqual(await readDir(store, actors.owner, base), [
      'admin',
      'member',
      'owner',
      'renamed',
      'visitor',
    ]);
    assert.equal(
      await readText(store, actors.owner, `${base}/renamed/rank`),
      '50',
    );
    assert.deepEqual(
      await readDir(store, actors.owner, `${base}/renamed/permissions`),
      ['invites.manage'],
    );
    assert.equal(
      await readText(store, actors.owner, `/${gid}/members/u-member`),
      'renamed',
    );
    const old = await store.open(
      actors.owner,
      path(`${base}/custom/rank`),
      StoreOptions.read,
    );
    assert.equal(old.ok, false);
  } finally {
    fixture.dispose();
  }
});

test('自定义角色可删除，使用中的角色不可删除', async () => {
  const fixture = await createGroupFixture();
  try {
    const { store, actors } = fixture;
    const gid = fixture.groups.private.gid;
    const base = `/${gid}/settings/roles`;

    await writeText(store, actors.owner, `${base}/unused/rank`, '20');
    const deleted = await store.rmdir(actors.owner, path(`${base}/unused`));
    assert.ok(deleted.ok);
    const missing = await store.open(
      actors.owner,
      path(`${base}/unused/rank`),
      StoreOptions.read,
    );
    assert.equal(missing.ok, false);

    await writeText(store, actors.owner, `${base}/used/rank`, '30');
    await writeText(store, actors.owner, `/${gid}/members/u-member`, 'used');
    const used = await store.rmdir(actors.owner, path(`${base}/used`));
    assert.equal(used.ok, false);
    if (!used.ok) assert.equal(used.error, 'directory not empty');

    const legacy = await store.open(
      actors.owner,
      path(`/${gid}/settings/memberRole`),
      StoreOptions.read,
    );
    assert.equal(legacy.ok, false);
    if (!legacy.ok) assert.equal(legacy.error, 'not found');
  } finally {
    fixture.dispose();
  }
});

test('owner/预设角色不可 rename/delete，非 roles.manage 不可操作', async () => {
  const fixture = await createGroupFixture();
  try {
    const { store, actors } = fixture;
    const gid = fixture.groups.private.gid;
    const base = `/${gid}/settings/roles`;

    for (const role of ['owner', 'admin', 'member', 'visitor']) {
      const renamed = await store.rename(
        actors.owner,
        path(`${base}/${role}`),
        path(`${base}/x-${role}`),
      );
      assert.equal(renamed.ok, false);
      if (!renamed.ok) assert.equal(renamed.error, 'permission denied');

      const deleted = await store.rmdir(actors.owner, path(`${base}/${role}`));
      assert.equal(deleted.ok, false);
      if (!deleted.ok) assert.equal(deleted.error, 'permission denied');
    }

    await writeText(store, actors.owner, `${base}/custom/rank`, '50');
    const adminRename = await store.rename(
      actors.admin,
      path(`${base}/custom`),
      path(`${base}/custom2`),
    );
    assert.equal(adminRename.ok, false);
    if (!adminRename.ok) assert.equal(adminRename.error, 'permission denied');

    const adminDelete = await store.rmdir(actors.admin, path(`${base}/custom`));
    assert.equal(adminDelete.ok, false);
    if (!adminDelete.ok) assert.equal(adminDelete.error, 'permission denied');
  } finally {
    fixture.dispose();
  }
});

test('群主转让后原群主固定变为 admin', async () => {
  const fixture = await createGroupFixture();
  try {
    const { store, actors } = fixture;
    const gid = fixture.groups.private.gid;

    await writeText(store, actors.owner, `/${gid}/owner`, actors.admin.uid);

    assert.equal(
      await readText(store, actors.owner, `/${gid}/owner`),
      actors.admin.uid,
    );
    assert.equal(
      await readText(store, actors.owner, `/${gid}/members/u-owner`),
      'admin',
    );
    assert.deepEqual(await readDir(store, actors.owner, `/${gid}/settings`), [
      'visibility',
      'roles',
    ]);
  } finally {
    fixture.dispose();
  }
});
