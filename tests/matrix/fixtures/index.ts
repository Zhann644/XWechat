import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Bytes,
  Kernel,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { Credential } from '@utils/cred';
import { Path } from '@utils/path';
import type { MountStore } from '@std/mount';
import { AccountStore } from '@stores/account';
import { GroupStore } from '@stores/group';
import { configureStores, root as storeRoot } from '@stores/runtime';

export type AccountActor =
  'anon' | 'guest' | 'alice' | 'bob' | 'loginAlice' | 'gateway';

export type GroupActor =
  'owner' | 'admin' | 'member' | 'outsider' | 'guest' | 'anon';

export type AccountFixture = {
  readonly store: AccountStore;
  readonly root: MountStore;
  readonly kernel: Kernel;
  readonly actors: Readonly<Record<AccountActor, Credential>>;
  readonly aliceUid: string;
  readonly aliceUxid: string;
  readonly bobUid: string;
  dispose(): void;
};

export type GroupFixture = {
  readonly store: GroupStore;
  readonly actors: Readonly<Record<GroupActor, Credential>>;
  readonly root: string;
  readonly groups: Readonly<
    Record<
      'private' | 'public',
      {
        readonly gid: string;
        readonly gxid: string;
        readonly mid: string;
        readonly invite: string;
      }
    >
  >;
  dispose(): void;
};

function at(value: string): Path {
  const parsed = Path.from(value);
  if (parsed === undefined) assert.fail(`invalid path: ${value}`);
  return parsed;
}

export function storePath(value: string): StorePath {
  return StorePath.of(at(value));
}

async function guestToken(store: AccountStore): Promise<string> {
  const opened = await store.open(
    Credential.create(''),
    storePath('/token'),
    StoreOptions.read,
  );
  if (!opened.ok) assert.fail(`token open failed: ${opened.error}`);
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) assert.fail(`token read failed: ${read.error}`);
  return Bytes.to(read.value);
}

async function continueSession(
  store: AccountStore,
  credential: Credential,
): Promise<{ uid: string; token: string }> {
  const parent = await store.open(
    credential,
    storePath('/continue'),
    StoreOptions.readWrite,
  );
  if (!parent.ok) assert.fail(`continue open failed: ${parent.error}`);
  const written = await store.write(
    parent.value,
    Bytes.empty,
    WriteOptions.overwrite,
  );
  await store.close(parent.value);
  if (!written.ok) assert.fail(`continue failed: ${written.error}`);

  const uid = await readTextPath(store, credential, '/continue/uid');
  const token = await readTextPath(store, credential, '/continue/token');
  return { uid, token };
}

async function readTextPath(
  store: AccountStore,
  credential: Credential,
  target: string,
): Promise<string> {
  const opened = await store.open(
    credential,
    storePath(target),
    StoreOptions.read,
  );
  if (!opened.ok) assert.fail(`open ${target} failed: ${opened.error}`);
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) assert.fail(`read ${target} failed: ${read.error}`);
  return Bytes.to(read.value);
}

async function register(
  store: AccountStore,
  password: string,
  uxid = '',
): Promise<{ uid: string; token: string }> {
  const token = await guestToken(store);
  const guest = Credential.create('', token);
  const opened = await store.open(
    guest,
    storePath('/register'),
    StoreOptions.write,
  );
  if (!opened.ok) assert.fail(`register open failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    Bytes.from(password),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) assert.fail(`register failed: ${written.error}`);

  const session = await continueSession(store, guest);
  if (uxid !== '') {
    const fd = await store.open(
      session,
      storePath(`/${session.uid}/uxid`),
      StoreOptions.write,
    );
    if (!fd.ok) assert.fail(`uxid open failed: ${fd.error}`);
    const set = await store.write(
      fd.value,
      Bytes.from(uxid),
      WriteOptions.overwrite,
    );
    await store.close(fd.value);
    if (!set.ok) assert.fail(`uxid write failed: ${set.error}`);
  }
  return session;
}

export async function createAccountFixture(): Promise<AccountFixture> {
  configureStores({ accountDb: ':memory:' });
  const kernel = new Kernel(storeRoot);
  storeRoot.attachKernel(kernel);
  const store = new AccountStore(kernel);
  storeRoot.mount(Path.from('/account') as Path, store);

  const aliceUxid = 'alice_uxid01';
  const alice = await register(store, 'secret', aliceUxid);
  const bob = await register(store, 'secret');
  const guest = await guestToken(store);
  const loginGuest = await guestToken(store);

  const actors: Record<AccountActor, Credential> = {
    anon: Credential.create(''),
    guest: Credential.create('', guest),
    alice: Credential.create(alice.uid, alice.token),
    bob: Credential.create(bob.uid, bob.token),
    loginAlice: Credential.create(alice.uid, loginGuest),
    gateway: Credential.create('0'),
  };

  return {
    store,
    root: storeRoot,
    kernel,
    actors,
    aliceUid: alice.uid,
    aliceUxid,
    bobUid: bob.uid,
    dispose: () => {
      storeRoot.unmount(Path.from('/account') as Path);
      store.dispose();
    },
  };
}

async function createGroup(
  store: GroupStore,
  credential: Credential,
): Promise<string> {
  const opened = await store.open(
    credential,
    storePath('/create'),
    StoreOptions.read,
  );
  if (!opened.ok) assert.fail(`create open failed: ${opened.error}`);
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) assert.fail(`create read failed: ${read.error}`);
  return Bytes.to(read.value);
}

async function writeText(
  store: GroupStore,
  credential: Credential,
  target: string,
  value: string,
): Promise<void> {
  const opened = await store.open(
    credential,
    storePath(target),
    StoreOptions.write,
  );
  if (!opened.ok) assert.fail(`open ${target} failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    Bytes.from(value),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) assert.fail(`write ${target} failed: ${written.error}`);
}

async function writeEmpty(
  store: GroupStore,
  credential: Credential,
  target: string,
): Promise<void> {
  const opened = await store.open(
    credential,
    storePath(target),
    StoreOptions.write,
  );
  if (!opened.ok) assert.fail(`open ${target} failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    Bytes.empty,
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) assert.fail(`write ${target} failed: ${written.error}`);
}

async function sendMessage(
  store: GroupStore,
  credential: Credential,
  gid: string,
): Promise<string> {
  const opened = await store.open(
    credential,
    storePath(`/${gid}/messages`),
    StoreOptions.readWrite,
  );
  if (!opened.ok) assert.fail(`messages open failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    Bytes.from('hello'),
    WriteOptions.overwrite,
  );
  if (!written.ok) {
    await store.close(opened.value);
    assert.fail(`message write failed: ${written.error}`);
  }
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) assert.fail(`message read failed: ${read.error}`);
  return Bytes.to(read.value);
}

async function createInvite(
  store: GroupStore,
  credential: Credential,
  gid: string,
): Promise<string> {
  const opened = await store.open(
    credential,
    storePath(`/${gid}/invites`),
    StoreOptions.readWrite,
  );
  if (!opened.ok) assert.fail(`invites open failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    Bytes.empty,
    WriteOptions.overwrite,
  );
  if (!written.ok) {
    await store.close(opened.value);
    assert.fail(`invite write failed: ${written.error}`);
  }
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) assert.fail(`invite read failed: ${read.error}`);
  return Bytes.to(read.value);
}

async function redeemInvite(
  store: GroupStore,
  credential: Credential,
  gid: string,
  code: string,
): Promise<void> {
  const opened = await store.open(
    credential,
    storePath(`/${gid}/invites/${code}`),
    StoreOptions.write,
  );
  if (!opened.ok) assert.fail(`invite redeem open failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    Bytes.empty,
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) assert.fail(`invite redeem failed: ${written.error}`);
}

async function setMemberRole(
  store: GroupStore,
  credential: Credential,
  gid: string,
  uid: string,
  role: string,
): Promise<void> {
  const opened = await store.open(
    credential,
    storePath(`/${gid}/members/${uid}`),
    StoreOptions.write,
  );
  if (!opened.ok) assert.fail(`member open failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    Bytes.from(role),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) assert.fail(`member role write failed: ${written.error}`);
}

async function inviteMember(
  store: GroupStore,
  gid: string,
  inviter: Credential,
  target: Credential,
  role: string,
): Promise<void> {
  const code = await createInvite(store, inviter, gid);
  await redeemInvite(store, target, gid, code);
  if (role !== 'member')
    await setMemberRole(store, inviter, gid, target.uid, role);
}

export async function createGroupFixture(): Promise<GroupFixture> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xwechat-matrix-'));
  configureStores({ groupsDir: root });
  const kernel = new Kernel(storeRoot);
  storeRoot.attachKernel(kernel);
  const store = new GroupStore(kernel);
  storeRoot.mount(Path.from('/group') as Path, store);

  const owners: Record<GroupActor, string> = {
    owner: 'u-owner',
    admin: 'u-admin',
    member: 'u-member',
    outsider: 'u-outsider',
    guest: '',
    anon: '',
  };
  const actors: Record<GroupActor, Credential> = {
    owner: Credential.create(owners.owner),
    admin: Credential.create(owners.admin),
    member: Credential.create(owners.member),
    outsider: Credential.create(owners.outsider),
    guest: Credential.create(''),
    anon: Credential.create(''),
  };

  const groups = {} as Record<
    'private' | 'public',
    { gid: string; gxid: string; mid: string; invite: string }
  >;

  for (const visibility of ['private', 'public'] as const) {
    const gid = await createGroup(store, actors.owner);
    const gxid = `gxid_${visibility}_abcdefgh`;
    await writeText(store, actors.owner, `/${gid}/name`, `G-${visibility}`);
    await writeText(store, actors.owner, `/${gid}/gxid`, gxid);
    await inviteMember(store, gid, actors.owner, actors.admin, 'admin');
    await inviteMember(store, gid, actors.owner, actors.member, 'member');

    await writeText(
      store,
      actors.owner,
      `/${gid}/settings/visibility`,
      visibility,
    );
    for (const permission of [
      'group.read',
      'members.read',
      'applications.apply',
    ])
      await writeEmpty(
        store,
        actors.owner,
        `/${gid}/settings/roles/visitor/permissions/${permission}`,
      );

    const mid = await sendMessage(store, actors.member, gid);
    const invite = await createInvite(store, actors.owner, gid);
    await writeText(
      store,
      actors.outsider,
      `/${gid}/applications/u-outsider`,
      'pending',
    );
    groups[visibility] = { gid, gxid, mid, invite };
  }

  return {
    store,
    actors,
    root,
    groups,
    dispose: () => {
      storeRoot.unmount(Path.from('/group') as Path);
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
