import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StoreResult } from '@kernel';
import { Path } from '@utils/path';
import { StoreRouter } from '@std/route';

test('StoreRouter：精确路径优先并提取 string 参数', async () => {
  const router = new StoreRouter();
  const calls: string[] = [];
  let params: readonly string[] = [];

  router.addRoute(
    'read',
    '<gid>/messages/<mid>/body',
    async (_fd, _options, gid, mid) => {
      params = [gid, mid];
      return StoreResult.ok(new Uint8Array());
    },
  );
  router.addRoute('read', 'token', async () => {
    calls.push('exact');
    return StoreResult.ok(new Uint8Array());
  });

  const exact = Path.from('/token');
  assert.ok(exact);
  const matched = router.match('read', exact);
  assert.ok(matched);
  if (matched) assert.equal(matched.route.on, 'token');

  const path = Path.from('/g1/messages/m1/body');
  assert.ok(path);
  await router.invoke('read', path, ['fd', { offset: 0, limit: 10 }]);
  assert.deepEqual(params, ['g1', 'm1']);

  const missing = router.match('read', Path.root);
  assert.equal(missing, undefined);
  assert.deepEqual(calls, []);
});
