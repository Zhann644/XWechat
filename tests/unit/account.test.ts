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
  ReadOptions,
  Registry,
  StoreOptions,
  StorePath,
  StoreResult,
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

/** read /token：拿一个 ULID 游客 token。 */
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
): Promise<StoreResult<Record<string, unknown>>> {
  const opened = await store.open(
    Credential.create('', token),
    StorePath.of(at('/continue')),
    StoreOptions.read,
  );
  if (!opened.ok)
    return opened as unknown as StoreResult<Record<string, unknown>>;

  const read = await store.read(opened.value, ReadOptions.all);
  await store.close(opened.value);
  if (!read.ok)
    return read as unknown as StoreResult<Record<string, unknown>>;

  const parsed = Bytes2JSON<Record<string, unknown>>(read.value);
  assert.ok(parsed);
  return StoreResult.ok(parsed);
}

/** 用游客 token 向 register 写 uid+password；token 会被转正。 */
async function register(
  store: AccountStore,
  uid: string,
  password: string,
): Promise<string> {
  const token = await guestToken(store);
  const opened = await store.open(
    Credential.create('', token),
    StorePath.of(at('/register')),
    StoreOptions.write,
  );
  assert.ok(opened.ok);
  if (!opened.ok) assert.fail('register open failed');

  const written = await store.write(
    opened.value,
    JSON2Bytes({ uid, password }),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  assert.equal(written.ok, true, `register failed: ${written.ok ? '' : written.error}`);
  return token;
}

/** 用游客 token 向 login 写 uid+password；token 会被转正。 */
async function login(
  store: AccountStore,
  uid: string,
  password: string,
): Promise<StoreResult<string>> {
  const token = await guestToken(store);
  const opened = await store.open(
    Credential.create('', token),
    StorePath.of(at('/login')),
    StoreOptions.write,
  );
  if (!opened.ok) return opened as unknown as StoreResult<string>;

  const written = await store.write(
    opened.value,
    JSON2Bytes({ uid, password }),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  if (!written.ok) return written as unknown as StoreResult<string>;
  return StoreResult.ok(token);
}

async function setPassword(
  store: AccountStore,
  uid: string,
  token: string,
  password: string,
): Promise<StoreResult<void>> {
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at(`/${uid}/password`)),
    StoreOptions.write,
  );
  if (!opened.ok) return opened;
  const written = await store.write(
    opened.value,
    Bytes.from(password),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written;
}

async function logoutAccount(
  store: AccountStore,
  uid: string,
  token: string,
): Promise<StoreResult<void>> {
  const opened = await store.open(
    Credential.create(uid, token),
    StorePath.of(at(`/${uid}/logout`)),
    StoreOptions.write,
  );
  if (!opened.ok) return opened;
  const written = await store.write(
    opened.value,
    Bytes.from('anything'),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  return written;
}

test('mkdir 已禁用', async () => {
  const { store } = setup();
  const result = await store.mkdir(
    Credential.create(''),
    StorePath.of(at('/alice')),
  );
  assert.equal(result.ok, false);
});

test('read token 发游客 token，continue 回显 guest 会话', async () => {
  const { store } = setup();
  const token = await guestToken(store);
  assert.ok(token.length > 0);

  const session = await continueSession(store, token);
  assert.ok(session.ok);
  if (session.ok) {
    assert.equal(session.value['uid'], '');
    assert.equal(session.value['guest'], true);
    assert.equal(session.value['token'], token);
  }
});

test('游客能读写公开字段，私有字段和 owner 操作被拒', async () => {
  const { store } = setup();
  await register(store, 'alice', 'secret');
  const guest = await guestToken(store);
  const cred = Credential.create('', guest);

  const board = await store.open(
    cred,
    StorePath.of(at('/alice/board')),
    StoreOptions.readWrite,
  );
  assert.ok(board.ok);
  if (!board.ok) return;

  const written = await store.write(
    board.value,
    Bytes.from('hello'),
    WriteOptions.overwrite,
  );
  assert.equal(written.ok, true);
  const read = await store.read(board.value, ReadOptions.all);
  await store.close(board.value);
  assert.ok(read.ok);
  if (read.ok) assert.equal(Bytes.to(read.value), 'hello');

  const nickname = await store.open(
    cred,
    StorePath.of(at('/alice/nickname')),
    StoreOptions.read,
  );
  assert.ok(nickname.ok);
  await store.close(nickname.value);

  for (const node of ['/alice/selfspace', '/alice/selfspace/email']) {
    const denied = await store.open(cred, StorePath.of(at(node)), StoreOptions.read);
    assert.equal(denied.ok, false, `${node} 不该对游客开放`);
  }

  const password = await store.open(
    cred,
    StorePath.of(at('/alice/password')),
    StoreOptions.write,
  );
  assert.equal(password.ok, false);

  const logout = await store.open(
    cred,
    StorePath.of(at('/alice/logout')),
    StoreOptions.write,
  );
  assert.equal(logout.ok, false);

  assert.equal(
    (await store.rename(cred, StorePath.of(at('/alice')), StorePath.of(at('/x'))))
      .ok,
    false,
  );
  assert.equal((await store.rmdir(cred, StorePath.of(at('/alice')))).ok, false);
});

test('register 用游客 token 建号并转正', async () => {
  const { store } = setup();
  const token = await register(store, 'alice', 'secret');

  const session = await continueSession(store, token);
  assert.ok(session.ok);
  if (session.ok) {
    assert.equal(session.value['uid'], 'alice');
    assert.equal(session.value['guest'], false);
  }

  const duplicate = await guestToken(store);
  const opened = await store.open(
    Credential.create('', duplicate),
    StorePath.of(at('/register')),
    StoreOptions.write,
  );
  assert.ok(opened.ok);
  if (!opened.ok) return;
  const again = await store.write(
    opened.value,
    JSON2Bytes({ uid: 'alice', password: 'other' }),
    WriteOptions.overwrite,
  );
  await store.close(opened.value);
  assert.equal(again.ok, false);
  assert.equal((await continueSession(store, duplicate)).ok, true);

  const reserved = await guestToken(store);
  const reservedFd = await store.open(
    Credential.create('', reserved),
    StorePath.of(at('/register')),
    StoreOptions.write,
  );
  assert.ok(reservedFd.ok);
  if (!reservedFd.ok) return;
  const denied = await store.write(
    reservedFd.value,
    JSON2Bytes({ uid: 'login', password: 'secret' }),
    WriteOptions.overwrite,
  );
  await store.close(reservedFd.value);
  assert.equal(denied.ok, false);
});

test('login 用游客 token 转正，密码错误保持游客', async () => {
  const { store } = setup();
  await register(store, 'alice', 'secret');

  const wrongToken = await guestToken(store);
  const wrongFd = await store.open(
    Credential.create('', wrongToken),
    StorePath.of(at('/login')),
    StoreOptions.write,
  );
  assert.ok(wrongFd.ok);
  if (!wrongFd.ok) return;
  const wrong = await store.write(
    wrongFd.value,
    JSON2Bytes({ uid: 'alice', password: 'wrong' }),
    WriteOptions.overwrite,
  );
  await store.close(wrongFd.value);
  assert.equal(wrong.ok, false);
  const stillGuest = await continueSession(store, wrongToken);
  assert.ok(stillGuest.ok);
  if (stillGuest.ok) assert.equal(stillGuest.value['guest'], true);

  const issued = await login(store, 'alice', 'secret');
  assert.ok(issued.ok);
  if (!issued.ok) return;
  const session = await continueSession(store, issued.value);
  assert.ok(session.ok);
  if (session.ok) assert.equal(session.value['uid'], 'alice');
});

test('改密码不踢已有 token', async () => {
  const { store } = setup();
  const first = await register(store, 'alice', 'secret');
  const second = await login(store, 'alice', 'secret');
  assert.ok(second.ok);
  if (!second.ok) return;

  assert.equal(
    (await setPassword(store, 'alice', first, 'next')).ok,
    true,
  );

  assert.ok((await continueSession(store, first)).ok);
  assert.ok((await continueSession(store, second.value)).ok);
  assert.ok((await login(store, 'alice', 'next')).ok);
});

test('改 uid 会吊销该账号所有 token', async () => {
  const { store } = setup();
  const first = await register(store, 'alice', 'secret');
  const second = await login(store, 'alice', 'secret');
  assert.ok(second.ok);
  if (!second.ok) return;

  const renamed = await store.rename(
    Credential.create('alice', first),
    StorePath.of(at('/alice')),
    StorePath.of(at('/alice2')),
  );
  assert.equal(renamed.ok, true);

  assert.equal((await continueSession(store, first)).ok, false);
  assert.equal((await continueSession(store, second.value)).ok, false);
  assert.ok((await login(store, 'alice2', 'secret')).ok);
});

test('logout 只吊销指定 token', async () => {
  const { store } = setup();
  const first = await register(store, 'alice', 'secret');
  const second = await login(store, 'alice', 'secret');
  assert.ok(second.ok);
  if (!second.ok) return;

  assert.equal((await logoutAccount(store, 'alice', first)).ok, true);
  assert.equal((await continueSession(store, first)).ok, false);
  assert.ok((await continueSession(store, second.value)).ok);
});

test('无效 token 和空身份不能碰普通路径，token 节点可用', async () => {
  const { store } = setup();
  const anon = Credential.create('');

  const denied = await store.open(
    anon,
    StorePath.of(at('/alice/board')),
    StoreOptions.read,
  );
  assert.equal(denied.ok, false);

  const fake = Credential.create('', 'nope');
  assert.equal((await continueSession(store, 'nope')).ok, false);
  assert.equal(
    (await store.open(fake, StorePath.of(at('/token')), StoreOptions.read)).ok,
    true,
  );
});

test('SQLite 持久化：游客 token 和 session 都还在', async () => {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'xwechat-account-'));
  const dbPath = nodePath.join(dir, 'accounts.db');

  try {
    const first = setup(dbPath);
    const guest = await guestToken(first.store);
    const session = await register(first.store, 'alice', 'secret');
    first.store.dispose();

    const second = setup(dbPath);
    const guestSession = await continueSession(second.store, guest);
    assert.ok(guestSession.ok);
    if (guestSession.ok) assert.equal(guestSession.value['guest'], true);

    const userSession = await continueSession(second.store, session);
    assert.ok(userSession.ok);
    if (userSession.ok) assert.equal(userSession.value['uid'], 'alice');

    assert.ok((await login(second.store, 'alice', 'secret')).ok);
    second.store.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
