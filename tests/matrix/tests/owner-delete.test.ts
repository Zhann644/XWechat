import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Bytes,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { Path } from '@utils/path';
import { GroupStore } from '@stores/group';
import { configureStores } from '@stores/runtime';
import { createAccountFixture } from '@matrix/fixtures';

function storePath(value: string): StorePath {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return StorePath.of(parsed);
}

test('群主删号：admin 继承，无 admin 解散', async () => {
  const fixture = await createAccountFixture();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-owner-'));
  configureStores({ groupsDir: path.join(root, 'groups') });
  const groups = new GroupStore(fixture.kernel);
  fixture.root.mount(Path.from('/group') as Path, groups);

  try {
    const owner = fixture.actors.alice;
    const admin = fixture.actors.bob;
    const account = fixture.store;

    const createGroup = async (): Promise<string> => {
      const fd = await groups.open(
        owner,
        storePath('/create'),
        StoreOptions.read,
      );
      assert.ok(fd.ok);
      if (!fd.ok) assert.fail('create failed');
      const read = await groups.read(fd.value, ReadOptions.all);
      await groups.close(fd.value);
      assert.ok(read.ok);
      if (!read.ok) assert.fail('create read failed');
      return Bytes.to(read.value);
    };

    const invite = async (gid: string): Promise<string> => {
      const fd = await groups.open(
        owner,
        storePath(`/${gid}/invites`),
        StoreOptions.readWrite,
      );
      assert.ok(fd.ok);
      if (!fd.ok) assert.fail('invite open failed');
      const written = await groups.write(
        fd.value,
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      const read = await groups.read(fd.value, ReadOptions.all);
      await groups.close(fd.value);
      assert.ok(read.ok);
      if (!read.ok) assert.fail('invite read failed');
      return Bytes.to(read.value);
    };

    const inherit = await createGroup();
    const dissolve = await createGroup();

    const code = await invite(inherit);
    const redeem = await groups.open(
      admin,
      storePath(`/${inherit}/invites/${code}`),
      StoreOptions.write,
    );
    assert.ok(redeem.ok);
    if (redeem.ok) {
      const written = await groups.write(
        redeem.value,
        Bytes.empty,
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await groups.close(redeem.value);
    }

    const promote = await groups.open(
      owner,
      storePath(`/${inherit}/members/${admin.uid}`),
      StoreOptions.write,
    );
    assert.ok(promote.ok);
    if (promote.ok) {
      const written = await groups.write(
        promote.value,
        Bytes.from('admin'),
        WriteOptions.overwrite,
      );
      assert.ok(written.ok);
      await groups.close(promote.value);
    }

    const removed = await account.rmdir(owner, storePath(`/${owner.uid}`));
    assert.ok(removed.ok);

    const ownerField = await groups.open(
      admin,
      storePath(`/${inherit}/owner`),
      StoreOptions.read,
    );
    assert.ok(ownerField.ok);
    if (ownerField.ok) {
      const read = await groups.read(ownerField.value, ReadOptions.all);
      assert.ok(read.ok);
      if (read.ok) assert.equal(Bytes.to(read.value), admin.uid);
      await groups.close(ownerField.value);
    }

    const gone = await groups.open(
      admin,
      storePath(`/${dissolve}`),
      StoreOptions.read,
    );
    assert.equal(gone.ok, false);
  } finally {
    fixture.dispose();
    groups.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
