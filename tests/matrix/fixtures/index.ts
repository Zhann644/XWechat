import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Bytes,
  Bytes2JSON,
  Credential,
  JSON2Bytes,
  Kernel,
  Path,
  ReadOptions,
  Registry,
  Store,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { AccountStore } from '../../../src/stores/account';
import { GroupStore } from '../../../src/stores/group';

export type AccountActor =
  'anon' | 'guest' | 'alice' | 'bob' | 'loginAlice' | 'gateway';

export type GroupActor =
  'owner' | 'admin' | 'member' | 'outsider' | 'guest' | 'anon';

export type AccountFixture = {
  readonly store: AccountStore;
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

async function readJson<T>(store: Store, fd: string): Promise<T> {
  const read = await store.read(fd, ReadOptions.all);
  if (!read.ok) assert.fail(`read failed: ${read.error}`);
  const value = Bytes2JSON<T>(read.value);
  if (value === undefined) assert.fail('invalid json');
  return value;
}

async function guestToken(store: AccountStore): Promise<string> {
  const opened = await store.open(
    Credential.create(''),
    storePath('/token'),
    StoreOptions.read,
  );
  if (!opened.ok) assert.fail(`token open failed: ${opened.error}`);
  const data = await readJson<{ token: string }>(store, opened.value);
  await store.close(opened.value);
  return data.token;
}

async function register(
  store: AccountStore,
  password: string,
  uxid = '',
): Promise<{ uid: string; token: string }> {
  const token = await guestToken(store);
  const opened = await store.open(
    Credential.create('', token),
    storePath('/register'),
    StoreOptions.write,
  );
  if (!opened.ok) assert.fail(`register open failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    JSON2Bytes(uxid === '' ? { password } : { password, uxid }),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) assert.fail(`register failed: ${written.error}`);

  const continued = await store.open(
    Credential.create('', token),
    storePath('/continue'),
    StoreOptions.read,
  );
  if (!continued.ok) assert.fail(`continue open failed: ${continued.error}`);
  const data = await readJson<{ uid: string; token: string }>(
    store,
    continued.value,
  );
  await store.close(continued.value);
  return { uid: data.uid, token };
}

export async function createAccountFixture(): Promise<AccountFixture> {
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const store = new AccountStore(registry, kernel, ':memory:');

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
    actors,
    aliceUid: alice.uid,
    aliceUxid,
    bobUid: bob.uid,
    dispose: () => store.dispose(),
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
  const data = await readJson<{ gid: string }>(store, opened.value);
  await store.close(opened.value);
  return data.gid;
}

async function writeJson(
  store: GroupStore,
  credential: Credential,
  target: string,
  payload: unknown,
  options: StoreOptions = StoreOptions.write,
): Promise<void> {
  const opened = await store.open(credential, storePath(target), options);
  if (!opened.ok) assert.fail(`open ${target} failed: ${opened.error}`);
  const written = await store.write(
    opened.value,
    JSON2Bytes(payload),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) assert.fail(`write ${target} failed: ${written.error}`);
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
    JSON2Bytes({ body: 'hello' }),
    WriteOptions.overwrite,
  );
  if (!written.ok) {
    await store.close(opened.value);
    assert.fail(`message write failed: ${written.error}`);
  }
  const data = await readJson<{ mid: string }>(store, opened.value);
  await store.close(opened.value);
  return data.mid;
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
    JSON2Bytes({}),
    WriteOptions.overwrite,
  );
  if (!written.ok) {
    await store.close(opened.value);
    assert.fail(`invite write failed: ${written.error}`);
  }
  const data = await readJson<{ code: string }>(store, opened.value);
  await store.close(opened.value);
  return data.code;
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
    JSON2Bytes({ role }),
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
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const store = new GroupStore(registry, kernel, root);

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

    await writeJson(store, actors.owner, `/${gid}/settings`, {
      visibility,
      roles: {
        visitor: {
          rank: 0,
          permissions: ['group.read', 'members.read', 'applications.apply'],
        },
      },
    });

    const mid = await sendMessage(store, actors.member, gid);
    const invite = await createInvite(store, actors.owner, gid);
    await writeJson(
      store,
      actors.outsider,
      `/${gid}/applications/u-outsider`,
      {},
    );
    groups[visibility] = { gid, gxid, mid, invite };
  }

  return {
    store,
    actors,
    root,
    groups,
    dispose: () => {
      store.dispose();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
