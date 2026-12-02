import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bytes, Credential, JSON2Bytes } from '@kernel';
import { sessionOf } from '../../src/gateway/auth';
import type { ClientCallRequest } from '../../src/gateway/protocol';
import { withCredential } from '../../src/gateway/request';

const identity = Credential.create('alice', 'session-token');

test('sessionOf 解析 continue 的会话', () => {
  const session = sessionOf(
    JSON2Bytes({ uid: 'alice', token: 't', guest: false }),
  );
  assert.deepEqual(session, { uid: 'alice', token: 't' });
});

test('sessionOf 也接受游客 uid 为空', () => {
  const session = sessionOf(
    JSON2Bytes({ uid: '', token: 'temp', guest: true }),
  );
  assert.deepEqual(session, { uid: '', token: 'temp' });
});

test('sessionOf 拒绝坏数据', () => {
  assert.equal(sessionOf(Bytes.from('not json')), undefined);
  assert.equal(
    sessionOf(JSON2Bytes({ uid: 'alice' })),
    undefined,
  );
});

test('带身份的方法把 Credential 补到第一个参数', () => {
  const names = [
    'open',
    'rename',
    'unlink',
    'getattr',
    'mkdir',
    'rmdir',
  ] as const;

  for (const name of names) {
    const request = { name, args: [] } as unknown as ClientCallRequest;
    const filled = withCredential(request, identity);
    assert.equal(filled.args[0], identity, `${name} 应注入 Credential`);
    assert.equal(request.args.length, 0, `${name} 不应修改原请求`);
  }
});

test('只用 fd 的方法原样返回', () => {
  const names = ['read', 'write', 'readdir', 'close'] as const;

  for (const name of names) {
    const request = { name, args: [] } as unknown as ClientCallRequest;
    assert.equal(
      withCredential(request, identity),
      request,
      `${name} 不该注入`,
    );
  }
});
