import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GatewayIdentity } from '../../src/gateway/auth';
import { verifyCredential } from '../../src/gateway/auth';
import type { ClientCallRequest } from '../../src/gateway/protocol';
import { withCredential } from '../../src/gateway/request';

const identity: GatewayIdentity = { uid: 'alice', token: 'not-checked' };

test('握手校验当前一律放行，uid 和 token 都保留', () => {
  const result = verifyCredential('alice', 'not-checked');
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.identity.uid, 'alice');
    assert.equal(result.identity.token, 'not-checked');
  }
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
    // kernel 只拿到 uid，token 留在 gateway。
    assert.deepEqual(filled.args[0], { uid: 'alice' }, `${name} 应注入 Credential`);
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
