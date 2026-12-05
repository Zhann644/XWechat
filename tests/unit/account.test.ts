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
import { AccountStore } from '../../src/stores/account';

function at(value: string): Path {
  const parsed = Path.from(value);
  assert.ok(parsed);
  return parsed;
}

function setup(dbPath = ':memory:') {
  const registry = new Registry();
  const kernel = new Kernel(registry);
  const store = new AccountStore(registry, kernel, dbPath);
  return { registry, kernel, store };
}

async function guestToken(store: AccountStore): Promise<string> {
  const opened = await store.open(
    Credential.create(''),
    StorePath.of(at('/token')),
    StoreOptions.read,
  );
  assert.ok(opened.ok);
  if (!opened.ok) assert.fail('token open failed');

  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  assert.ok(read.ok);
  if (!read.ok) assert.fail('token read failed');

  const data = Bytes2JSON<{ token: string }>(read.value);
  assert.ok(data);
  return data.token;
}

async function continueSession(
  store: AccountStore,
  token: string,
  uid = '',
): Promise<Record<string, unknown> | undefined> {
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at('/continue')),
    StoreOptions.read,
  );
  if (!opened.ok) return undefined;

  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) return undefined;
  return Bytes2JSON<Record<string, unknown>>(read.value);
}

async function register(
  store: AccountStore,
  password: string,
  uxid = '',
): Promise<{ uid: string; token: string } | undefined> {
  const token = await guestToken(store);
  const opened = await store.open(
    Credential.create('', token),
    StorePath.of(at('/register')),
    StoreOptions.write,
  );
  if (!opened.ok) return undefined;

  const written = await store.write(
    opened.value,
    JSON2Bytes(uxid === '' ? { password } : { password, uxid }),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) return undefined;

  const session = await continueSession(store, token);
  if (session === undefined) return undefined;
  const uid = session['uid'];
  if (typeof uid !== 'string') return undefined;
  return { uid, token };
}

async function login(
  store: AccountStore,
  uid: string,
  password: string,
): Promise<string | undefined> {
  const token = await guestToken(store);
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at('/login')),
    StoreOptions.write,
  );
  if (!opened.ok) return undefined;

  const written = await store.write(
    opened.value,
    JSON2Bytes({ password }),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) return undefined;
  return token;
}

async function setPassword(
  store: AccountStore,
  uid: string,
  token: string,
  password: string,
): Promise<boolean> {
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at(`/${uid}/password`)),
    StoreOptions.write,
  );
  if (!opened.ok) return false;
  const written = await store.write(
    opened.value,
    Bytes.from(password),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written.ok;
}

async function logout(
  store: AccountStore,
  uid: string,
  token: string,
): Promise<boolean> {
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at('/logout')),
    StoreOptions.write,
  );
  if (!opened.ok) return false;
  const written = await store.write(
    opened.value,
    Bytes.empty,
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written.ok;
}

async function setUxid(
  store: AccountStore,
  uid: string,
  token: string,
  uxid: string,
): Promise<boolean> {
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at(`/${uid}/uxid`)),
    StoreOptions.write,
  );
  if (!opened.ok) return false;
  const written = await store.write(
    opened.value,
    Bytes.from(uxid),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written.ok;
}

async function readField(
  store: AccountStore,
  uid: string,
  token: string,
  field: string,
): Promise<string | undefined> {
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at(`/${uid}/${field}`)),
    StoreOptions.read,
  );
  if (!opened.ok) return undefined;
  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok) return undefined;
  return Bytes.to(read.value);
}

async function verify(
  store: AccountStore,
  uid: string,
  token: string,
): Promise<{ ok: boolean; error?: string }> {
  const opened = await store.open(
    Credential.create('0'),
    StorePath.of(at('/verify')),
    StoreOptions.write,
  );
  if (!opened.ok) return { ok: false, error: opened.error };

  const written = await store.write(
    opened.value,
    JSON2Bytes({ uid, token }),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written.ok ? { ok: true } : { ok: false, error: written.error };
}

test('/verify：只接受 uid=0 调用，合法身份返回 ok，非法身份返回 invalid argument', async () => {
  const { store } = setup();
  const guest = await guestToken(store);
  assert.equal((await verify(store, '', guest)).ok, true);

  const account = await register(store, 'secret');
  assert.ok(account);
  if (!account) return;
  assert.equal((await verify(store, account.uid, account.token)).ok, true);

  const wrongToken = await verify(store, account.uid, guest);
  assert.equal(wrongToken.ok, false);
  assert.equal(wrongToken.error, 'invalid argument');

  const wrongUid = await verify(store, 'not-this-user', guest);
  assert.equal(wrongUid.ok, false);
  assert.equal(wrongUid.error, 'invalid argument');

  const zeroPayload = await verify(store, '0', guest);
  assert.equal(zeroPayload.ok, false);
  assert.equal(zeroPayload.error, 'invalid argument');

  const notGateway = await store.open(
    Credential.create(account.uid, account.token),
    StorePath.of(at('/verify')),
    StoreOptions.write,
  );
  assert.equal(notGateway.ok, false);
  if (!notGateway.ok) assert.equal(notGateway.error, 'permission denied');

  const opened = await store.open(
    Credential.create('0'),
    StorePath.of(at('/verify')),
    StoreOptions.write,
  );
  assert.ok(opened.ok);
  if (!opened.ok) return;
  const read = await store.read(opened.value, ReadOptions.all);
  assert.equal(read.ok, false);
  if (!read.ok) assert.equal(read.error, 'permission denied');
  await store.close(opened.value);
});

test('mkdir 已禁用', async () => {
  const { store } = setup();
  const result = await store.mkdir(
    Credential.create(''),
    StorePath.of(at('/alice')),
  );
  assert.equal(result.ok, false);
});

test('read token 发游客 token；游客不能 continue', async () => {
  const { store } = setup();
  const token = await guestToken(store);
  assert.ok(token.length > 0);

  assert.equal(await continueSession(store, token), undefined);
});

test('register 系统生成 uid，游客 token 转正', async () => {
  const { store } = setup();
  const first = await register(store, 'secret');
  assert.ok(first);
  if (!first) return;

  assert.ok(first.uid.length > 0);
  assert.notEqual(first.uid, '0');

  const session = await continueSession(store, first.token, first.uid);
  assert.ok(session);
  if (session) {
    assert.equal(session['uid'], first.uid);
    assert.equal(session['token'], first.token);
  }

  const second = await register(store, 'secret');
  assert.ok(second);
  if (!second) return;
  assert.notEqual(second.uid, first.uid);
});

test('uxid：>10 字符、唯一，可用 uid 或 uxid 登录', async () => {
  const { store } = setup();
  const uxid = 'uxid_abcdefgh'; // 13 字符
  const account = await register(store, 'secret', uxid);
  assert.ok(account);
  if (!account) return;

  const byUxid = await login(store, uxid, 'secret');
  assert.ok(byUxid);
  if (byUxid) assert.ok(await continueSession(store, byUxid, account.uid));

  assert.ok(await login(store, account.uid, 'secret'));

  // 重复 uxid、长度不足、含 / 都被拒
  assert.equal(await register(store, 'secret', uxid), undefined);
  assert.equal(await register(store, 'secret', 'abcdefghij'), undefined);
  assert.equal(await register(store, 'secret', 'abc/defghijk'), undefined);

  // 注册后设置 uxid
  const other = await register(store, 'secret');
  assert.ok(other);
  if (!other) return;

  assert.equal(
    await setUxid(store, other.uid, other.token, 'abcdefghijk'),
    true,
  );
  assert.equal(
    await readField(store, other.uid, other.token, 'uxid'),
    'abcdefghijk',
  );
  assert.ok(await login(store, 'abcdefghijk', 'secret'));

  // 不能和已有 uxid / 已有 uid 重复
  assert.equal(await setUxid(store, other.uid, other.token, uxid), false);
  assert.equal(await setUxid(store, other.uid, other.token, other.uid), false);
  assert.equal(
    await setUxid(store, other.uid, other.token, 'abcdefghij'),
    false,
  );
});

test('login 用 cred.uid + password 转正；密码错保持游客', async () => {
  const { store } = setup();
  const account = await register(store, 'secret');
  assert.ok(account);
  if (!account) return;

  assert.equal(await login(store, account.uid, 'wrong'), undefined);

  const token = await login(store, account.uid, 'secret');
  assert.ok(token);
  if (!token) return;

  const session = await continueSession(store, token, account.uid);
  assert.ok(session);
  if (session) assert.equal(session['uid'], account.uid);
});

test('游客能读 nickname 和账号目录，不能读 email/password', async () => {
  const { store } = setup();
  const account = await register(store, 'secret');
  assert.ok(account);
  if (!account) return;

  const guest = await guestToken(store);
  const cred = Credential.create('', guest);

  const nickname = await store.open(
    cred,
    StorePath.of(at(`/${account.uid}/nickname`)),
    StoreOptions.read,
  );
  assert.ok(nickname.ok);
  await store.close(nickname.value);

  const writeNickname = await store.open(
    cred,
    StorePath.of(at(`/${account.uid}/nickname`)),
    StoreOptions.write,
  );
  assert.equal(writeNickname.ok, false);

  const email = await store.open(
    cred,
    StorePath.of(at(`/${account.uid}/email`)),
    StoreOptions.read,
  );
  assert.equal(email.ok, false);

  const password = await store.open(
    cred,
    StorePath.of(at(`/${account.uid}/password`)),
    StoreOptions.write,
  );
  assert.equal(password.ok, false);

  const dir = await store.open(
    cred,
    StorePath.of(at(`/${account.uid}`)),
    StoreOptions.read,
  );
  assert.ok(dir.ok);
  const listed = await store.readdir(dir.value, ReadDirOptions.all);
  const page = await store.readdir(dir.value, ReadDirOptions.page(1, 1));
  await store.close(dir.value);
  assert.ok(listed.ok);
  if (listed.ok) assert.deepEqual(listed.value, ['uxid', 'nickname', 'email']);
  assert.ok(page.ok);
  if (page.ok) assert.deepEqual(page.value, ['nickname']);
});

test('本人能写 nickname/email；改密码不踢已有 token', async () => {
  const { store } = setup();
  const account = await register(store, 'secret');
  assert.ok(account);
  if (!account) return;

  const cred = Credential.create(account.uid, account.token);

  const nickname = await store.open(
    cred,
    StorePath.of(at(`/${account.uid}/nickname`)),
    StoreOptions.readWrite,
  );
  assert.ok(nickname.ok);
  if (!nickname.ok) return;
  assert.equal(
    (
      await store.write(
        nickname.value,
        Bytes.from('Alice'),
        WriteOptions.overwrite,
      )
    ).ok,
    true,
  );
  await store.close(nickname.value);

  const email = await store.open(
    cred,
    StorePath.of(at(`/${account.uid}/email`)),
    StoreOptions.readWrite,
  );
  assert.ok(email.ok);
  if (!email.ok) return;
  assert.equal(
    (
      await store.write(
        email.value,
        Bytes.from('a@example.com'),
        WriteOptions.overwrite,
      )
    ).ok,
    true,
  );
  await store.close(email.value);

  assert.equal(
    await setPassword(store, account.uid, account.token, 'next'),
    true,
  );
  assert.ok(await continueSession(store, account.token, account.uid));

  const next = await login(store, account.uid, 'next');
  assert.ok(next);
  if (next) assert.ok(await continueSession(store, next, account.uid));
  assert.equal(await login(store, account.uid, 'secret'), undefined);
});

test('rename 不支持；rmdir 只允许本人', async () => {
  const { store } = setup();
  const account = await register(store, 'secret');
  assert.ok(account);
  if (!account) return;

  const cred = Credential.create(account.uid, account.token);
  assert.equal(
    (
      await store.rename(
        cred,
        StorePath.of(at(`/${account.uid}`)),
        StorePath.of(at('/alice')),
      )
    ).ok,
    false,
  );

  const guest = await guestToken(store);
  assert.equal(
    (
      await store.rmdir(
        Credential.create('', guest),
        StorePath.of(at(`/${account.uid}`)),
      )
    ).ok,
    false,
  );
});

test('logout 只吊销指定 token；游客也能 logout 自己的 token', async () => {
  const { store } = setup();
  const first = await register(store, 'secret');
  assert.ok(first);
  if (!first) return;

  const second = await login(store, first.uid, 'secret');
  assert.ok(second);
  if (!second) return;

  assert.equal(await logout(store, first.uid, first.token), true);
  assert.equal(await continueSession(store, first.token, first.uid), undefined);
  assert.ok(await continueSession(store, second, first.uid));

  const guest = await guestToken(store);
  assert.equal(await logout(store, '', guest), true);
  assert.equal(await continueSession(store, guest), undefined);
});

test('readdir /account 只列账号，不列 empty', async () => {
  const { store } = setup();
  const account = await register(store, 'secret');
  assert.ok(account);
  if (!account) return;

  const root = await store.open(
    Credential.create(account.uid, account.token),
    StorePath.of(at('/')),
    StoreOptions.read,
  );
  assert.ok(root.ok);
  if (!root.ok) return;
  const listed = await store.readdir(root.value, ReadDirOptions.all);
  await store.close(root.value);

  assert.ok(listed.ok);
  if (listed.ok) {
    assert.ok(listed.value.includes(account.uid));
    assert.equal(listed.value.includes(''), false);
  }
});

test('register 空密码、login 空 uid 被拒', async () => {
  const { store } = setup();
  assert.equal(await register(store, ''), undefined);

  const token = await guestToken(store);
  const opened = await store.open(
    Credential.create('', token),
    StorePath.of(at('/login')),
    StoreOptions.write,
  );
  assert.equal(opened.ok, false);
});

test('SQLite 持久化：账号与游客 token 都还在', async () => {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'xwechat-account-'));
  const dbPath = nodePath.join(dir, 'accounts.db');

  try {
    const first = setup(dbPath);
    const account = await register(first.store, 'secret', 'persist_uxid');
    assert.ok(account);
    if (!account) return;
    const guest = await guestToken(first.store);
    first.store.dispose();

    const second = setup(dbPath);
    assert.ok(await continueSession(second.store, account.token, account.uid));

    const guestRead = await second.store.open(
      Credential.create('', guest),
      StorePath.of(at(`/${account.uid}/nickname`)),
      StoreOptions.read,
    );
    assert.ok(guestRead.ok);
    await second.store.close(guestRead.value);

    assert.ok(await login(second.store, account.uid, 'secret'));
    assert.ok(await login(second.store, 'persist_uxid', 'secret'));
    second.store.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
