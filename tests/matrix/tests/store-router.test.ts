import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StoreResult } from '@kernel';
import { Path } from '@utils/path';
import { StoreRouter } from '@std/route';

test('StoreRouter：非法 pattern 拒绝', () => {
  const router = new StoreRouter();
  const handler = async () => StoreResult.ok(new Uint8Array());

  for (const pattern of [
    '<gid',
    'a/<',
    '<a><b>',
    'a//b',
    'a/<bad name>',
    'a/<gid>/',
  ])
    assert.equal(router.addRoute('read', pattern, handler).ok, false, pattern);

  assert.equal(router.addRoute('read', 'a/<gid>', handler).ok, true);
  assert.equal(
    router.match('read', Path.from('/a/x') as Path) !== undefined,
    true,
  );

  assert.equal(Path.isValidSegment('gid'), true);
  assert.equal(Path.isValidSegment(''), false);
  assert.equal(Path.isValidSegment('.'), false);
  assert.equal(Path.isValidSegment('..'), false);
  assert.equal(Path.isValidSegment('<gid>'), false);
  assert.equal(Path.isValidSegment('a/b'), false);
});

test('StoreRouter：长参数路径不受递归类型限制', async () => {
  const router = new StoreRouter();
  const pattern = '<gid>/messages/<mid>/body/<a>/<b>/<c>/<d>/<e>/<f>';
  const route = router.addRoute('read', pattern, async () => {
    return StoreResult.ok(new Uint8Array());
  });
  assert.equal(route.ok, true);

  const matched = router.match(
    'read',
    Path.from('/g/messages/m/body/1/2/3/4/5/6') as Path,
  );
  assert.ok(matched);
  if (matched) assert.equal(matched.params.length, 8);
});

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
