import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import {
  Bytes,
  Bytes2JSON,
  Credential,
  JSON2Bytes,
  Kernel,
  Path,
  ReadDirOptions,
  ReadOptions,
  Registry,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { GroupStore, removeAccountFromGroups } from '../../src/stores/group';

function at(value: string): Path {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return parsed;
}

function setup() {
  const root = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'xwechat-group-'));
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const store = new GroupStore(registry, kernel, root);
  return { root, store };
}

async function createGroup(store: GroupStore, owner: string): Promise<string> {
  const opened = await store.open(
    Credential.create(owner),
    StorePath.of(at('/create')),
    StoreOptions.read,
  );
  assert.ok(opened.ok);
  if (!opened.ok) assert.fail('create open failed');

  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  assert.ok(read.ok);
  if (!read.ok) assert.fail('create read failed');

  const data = Bytes2JSON<{ gid: string }>(read.value);
  assert.ok(data);
  return data.gid;
}

async function openPath(
  store: GroupStore,
  uid: string,
  path: string,
  options: StoreOptions,
): ReturnType<GroupStore['open']> {
  return store.open(Credential.create(uid), StorePath.of(at(path)), options);
}

async function writeJson(
  store: GroupStore,
  uid: string,
  path: string,
  payload: unknown,
  options: StoreOptions = StoreOptions.write,
): Promise<boolean> {
  const opened = await openPath(store, uid, path, options);
  if (!opened.ok) return false;
  const written = await store.write(
    opened.value,
    JSON2Bytes(payload),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written.ok;
}

async function writeText(
  store: GroupStore,
  uid: string,
  path: string,
  text: string,
): Promise<boolean> {
  const opened = await openPath(store, uid, path, StoreOptions.write);
  if (!opened.ok) return false;
  const written = await store.write(
    opened.value,
    Bytes.from(text),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written.ok;
}

async function readText(
  store: GroupStore,
  uid: string,
  path: string,
): Promise<string | undefined> {
  const opened = await openPath(store, uid, path, StoreOptions.read);
  if (!opened.ok) return undefined;
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) return undefined;
  return Bytes.to(read.value);
}

async function readJson(
  store: GroupStore,
  uid: string,
  path: string,
): Promise<Record<string, unknown> | undefined> {
  const text = await readText(store, uid, path);
  if (text === undefined) return undefined;
  return JSON.parse(text) as Record<string, unknown>;
}

async function readNames(
  store: GroupStore,
  uid: string,
  path: string,
  options: ReadDirOptions = ReadDirOptions.all,
): Promise<string[] | undefined> {
  const opened = await openPath(store, uid, path, StoreOptions.read);
  if (!opened.ok) return undefined;
  const listed = await store.readdir(opened.value, options);
  await store.close(opened.value);
  return listed.ok ? listed.value : undefined;
}

async function createInvite(
  store: GroupStore,
  uid: string,
  gid: string,
  role: 'admin' | 'member' = 'member',
): Promise<string | undefined> {
  const opened = await openPath(
    store,
    uid,
    `/${gid}/invites`,
    StoreOptions.readWrite,
  );
  if (!opened.ok) return undefined;
  const written = await store.write(
    opened.value,
    JSON2Bytes({ role }),
    WriteOptions.overwrite,
  );
  if (!written.ok) {
    await store.close(opened.value);
    return undefined;
  }
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) return undefined;
  const data = Bytes2JSON<{ code: string }>(read.value);
  return data?.code;
}

async function sendMessage(
  store: GroupStore,
  uid: string,
  gid: string,
  body: string,
): Promise<string | undefined> {
  const opened = await openPath(
    store,
    uid,
    `/${gid}/messages`,
    StoreOptions.readWrite,
  );
  assert.ok(opened.ok, `message open failed: ${opened.ok ? '' : opened.error}`);
  const written = await store.write(
    opened.value,
    JSON2Bytes({ body }),
    WriteOptions.overwrite,
  );
  assert.ok(written.ok, `message write failed: ${written.ok ? '' : written.error}`);
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  assert.ok(read.ok, `message read failed: ${read.ok ? '' : read.error}`);
  const data = Bytes2JSON<{ mid: string }>(read.value);
  return data?.mid;
}

test('create 原子生成 gid；同一个 fd 重复 read 返回同一个 gid', async () => {
  const { root, store } = setup();
  try {
    const first = await createGroup(store, 'owner');
    const second = await createGroup(store, 'owner');
    assert.notEqual(first, second);

    const opened = await openPath(
      store,
      'owner',
      '/create',
      StoreOptions.read,
    );
    assert.ok(opened.ok);
    if (!opened.ok) return;
    const readOne = await store.read(opened.value, ReadOptions.all);
    const readTwo = await store.read(opened.value, ReadOptions.all);
    await store.close(opened.value);
    assert.ok(readOne.ok && readTwo.ok);
    if (readOne.ok && readTwo.ok)
      assert.equal(Bytes.to(readOne.value), Bytes.to(readTwo.value));

    const extra = Bytes2JSON<{ gid: string }>(readOne.ok ? readOne.value : Bytes.empty);
    assert.ok(extra);
    if (extra) {
      assert.deepEqual(
        await readNames(store, 'owner', '/'),
        [first, second, extra.gid].sort(),
      );
    }
    assert.equal(await readText(store, 'owner', `/${first}/name`), '');
    const settings = await readJson(store, 'owner', `/${first}/settings`);
    assert.equal(settings?.['visibility'], 'private');
  } finally {
    store.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('name/gxid/settings 与 gxid 唯一性', async () => {
  const { root, store } = setup();
  try {
    const gid = await createGroup(store, 'owner');
    assert.equal(
      await writeText(store, 'owner', `/${gid}/name`, 'Team'),
      true,
    );
    assert.equal(await readText(store, 'owner', `/${gid}/name`), 'Team');

    const gxid = 'gxid_abcdefgh';
    assert.equal(await writeText(store, 'owner', `/${gid}/gxid`, gxid), true);
    assert.equal(await readText(store, 'owner', `/${gid}/gxid`), gxid);
    assert.equal(
      await writeText(store, 'owner', `/${gid}/gxid`, 'gxid_12345678'),
      true,
    );
    assert.equal(
      await writeText(store, 'owner', `/${gid}/gxid`, 'gxid_123'),
      false,
    );

    assert.equal(
      await writeJson(store, 'owner', `/${gid}/settings`, {
        visibility: 'public',
        join: { invite: true, apply: true },
      }),
      true,
    );
    const settings = await readJson(store, 'owner', `/${gid}/settings`);
    assert.equal(settings?.['visibility'], 'public');
    assert.equal(
      (settings?.['join'] as Record<string, unknown>)['invite'],
      true,
    );

    const other = await createGroup(store, 'owner');
    assert.equal(
      await writeText(store, 'owner', `/${other}/gxid`, 'gxid_12345678'),
      false,
    );
  } finally {
    store.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('成员、角色和群主转让', async () => {
  const { root, store } = setup();
  try {
    const gid = await createGroup(store, 'owner');
    assert.equal(
      await writeJson(store, 'owner', `/${gid}/members/alice`, {
        role: 'member',
      }),
      true,
    );
    assert.equal(
      await writeJson(store, 'owner', `/${gid}/members/bob`, {
        role: 'admin',
      }),
      true,
    );
    assert.equal(
      await readText(store, 'owner', `/${gid}/members/alice`),
      'member',
    );
    assert.equal(
      await readText(store, 'owner', `/${gid}/members/bob`),
      'admin',
    );

    // admin 不能加 admin
    assert.equal(
      await writeJson(store, 'bob', `/${gid}/members/carol`, {
        role: 'admin',
      }),
      false,
    );

    assert.equal(
      await writeJson(store, 'owner', `/${gid}/owner`, { uid: 'bob' }),
      true,
    );
    assert.equal(await readText(store, 'bob', `/${gid}/owner`), 'bob');
    assert.equal(
      await readText(store, 'owner', `/${gid}/members/owner`),
      'admin',
    );

    assert.equal(
      await writeJson(store, 'alice', `/${gid}/leave`, {}),
      true,
    );
    assert.equal(
      await readText(store, 'owner', `/${gid}/members/alice`),
      undefined,
    );
  } finally {
    store.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('visibility：private/meta/public 的读权限', async () => {
  const { root, store } = setup();
  try {
    const gid = await createGroup(store, 'owner');
    assert.equal(
      await writeJson(store, 'owner', `/${gid}/members/alice`, {
        role: 'member',
      }),
      true,
    );
    assert.equal(await readText(store, 'outsider', `/${gid}/name`), undefined);

    assert.equal(
      await writeJson(store, 'owner', `/${gid}/settings`, {
        visibility: 'meta',
      }),
      true,
    );
    assert.equal(
      await readText(store, 'outsider', `/${gid}/name`),
      '',
    );
    assert.equal(
      await readNames(store, 'outsider', `/${gid}/members`),
      undefined,
    );
    assert.equal(
      await readNames(store, 'outsider', `/${gid}/messages`),
      undefined,
    );

    assert.equal(
      await writeJson(store, 'owner', `/${gid}/settings`, {
        visibility: 'public',
      }),
      true,
    );
    assert.deepEqual(
      await readNames(store, 'outsider', `/${gid}/members`),
      ['alice', 'owner'],
    );
    assert.equal(
      await readNames(store, 'outsider', `/${gid}/messages`),
      undefined,
    );
  } finally {
    store.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('消息写入、读取和 readdir 分页', async () => {
  const { root, store } = setup();
  try {
    const gid = await createGroup(store, 'owner');
    assert.equal(
      await writeJson(store, 'owner', `/${gid}/members/alice`, {
        role: 'member',
      }),
      true,
    );
    const first = await sendMessage(store, 'alice', gid, 'one');
    const second = await sendMessage(store, 'alice', gid, 'two');
    const third = await sendMessage(store, 'alice', gid, 'three');
    assert.ok(first && second && third);

    const page = await readNames(
      store,
      'alice',
      `/${gid}/messages`,
      ReadDirOptions.page(1, 1),
    );
    assert.equal(page?.length, 1);
    if (page?.[0]) {
      assert.equal(
        await readText(store, 'alice', `/${gid}/messages/${page[0]}`),
        'two',
      );
    }

    assert.equal(
      await readNames(store, 'outsider', `/${gid}/messages`),
      undefined,
    );
  } finally {
    store.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('邀请码单次使用；申请审批', async () => {
  const { root, store } = setup();
  try {
    const gid = await createGroup(store, 'owner');
    assert.equal(
      await writeJson(store, 'owner', `/${gid}/settings`, {
        join: { invite: true, apply: true },
      }),
      true,
    );

    const code = await createInvite(store, 'owner', gid);
    assert.ok(code);
    if (!code) return;

    assert.equal(
      await writeJson(store, 'alice', `/${gid}/join`, { code }),
      true,
    );
    assert.equal(
      await readText(store, 'owner', `/${gid}/members/alice`),
      'member',
    );
    assert.equal(
      await writeJson(store, 'bob', `/${gid}/join`, { code }),
      false,
    );

    assert.equal(
      await writeJson(store, 'carol', `/${gid}/apply`, {}),
      true,
    );
    assert.deepEqual(
      await readNames(store, 'owner', `/${gid}/applications`),
      ['carol'],
    );
    assert.equal(
      await writeJson(store, 'owner', `/${gid}/applications/carol`, {
        status: 'approved',
      }),
      true,
    );
    assert.equal(
      await readText(store, 'owner', `/${gid}/members/carol`),
      'member',
    );
  } finally {
    store.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rmdir 解散群；账号删除清理成员但保留消息', async () => {
  const { root, store } = setup();
  try {
    const gid = await createGroup(store, 'owner');
    assert.equal(
      await writeJson(store, 'owner', `/${gid}/members/alice`, {
        role: 'member',
      }),
      true,
    );
    const mid = await sendMessage(store, 'alice', gid, 'keep me');
    assert.ok(mid);

    removeAccountFromGroups('alice', root);
    assert.equal(
      await readText(store, 'owner', `/${gid}/members/alice`),
      undefined,
    );
    assert.equal(
      await readText(store, 'owner', `/${gid}/messages/${mid}`),
      'keep me',
    );
    assert.equal(await openPath(store, 'alice', `/${gid}`, StoreOptions.read).then((r) => r.ok), false);

    const removed = await store.rmdir(
      Credential.create('owner'),
      StorePath.of(at(`/${gid}`)),
    );
    assert.equal(removed.ok, true);
    assert.deepEqual(await readNames(store, 'owner', '/'), []);
  } finally {
    store.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
