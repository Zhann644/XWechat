import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Bytes,
  Bytes2JSON,
  Credential,
  JSON2Bytes,
  Path,
  ReadOptions,
  StoreCallResult,
  StoreFd,
  StoreNetFrame,
  StoreOptions,
  StorePath,
  StoreResult,
} from '@kernel';

test('StoreResult 的 void 重载', () => {
  const ok = StoreResult.ok();
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value, undefined);

  const failed = StoreResult.error('not found');
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.equal(failed.error, 'not found');
});

test('JSON2Bytes / Bytes2JSON 往返', () => {
  const bytes = JSON2Bytes({ uid: 'alice', token: 't' });
  assert.deepEqual(Bytes2JSON(bytes), { uid: 'alice', token: 't' });
  assert.equal(Bytes2JSON(Bytes.from('not json')), undefined);
});

test('Bytes 编解码与切片', () => {
  const bytes = Bytes.from('hello');
  assert.equal(Bytes.to(bytes), 'hello');
  assert.equal(Bytes.to(Bytes.slice(bytes, ReadOptions.all)), 'hello');
  assert.equal(Bytes.to(Bytes.slice(bytes, { offset: 1, limit: 3 })), 'ell');
  assert.equal(Bytes.slice(bytes, { offset: 99, limit: 3 }).length, 0);
});

test('帧里的字节走 base64 再还原', () => {
  const frame: StoreNetFrame = {
    kind: 'return',
    id: '1',
    result: StoreCallResult.ok(StoreResult.ok(Bytes.from('hi'))),
  };

  const wire = JSON.parse(JSON.stringify(StoreNetFrame.toWire(frame)));
  const back = StoreNetFrame.fromWire(wire);

  assert.equal(back.kind, 'return');
  if (back.kind !== 'return') return;
  assert.equal(back.id, '1');
  assert.equal(back.result.ok, true);
  if (!back.result.ok) return;

  const inner = back.result.value;
  assert.equal(inner.ok, true);
  if (!inner.ok) return;
  assert.equal(Bytes.to(inner.value as Bytes), 'hi');
});

test('StorePath 过 JSON 后还原成 Path', () => {
  const absolute = Path.from('/a/b');
  const relative = Path.from('/b');
  assert.ok(absolute);
  assert.ok(relative);

  const frame: StoreNetFrame = {
    kind: 'call',
    id: '2',
    request: {
      name: 'open',
      args: [
        Credential.create('u'),
        StorePath.of(absolute, relative),
        StoreOptions.read,
      ],
    },
  };

  const wire = JSON.parse(JSON.stringify(StoreNetFrame.toWire(frame)));
  const back = StoreNetFrame.fromWire(wire);

  assert.equal(back.kind, 'call');
  if (back.kind !== 'call') return;
  assert.equal(back.request.name, 'open');
  if (back.request.name !== 'open') return;

  const restored = back.request.args[1];
  assert.ok(restored.absolute instanceof Path);
  assert.equal(restored.absolute.toString(), '/a/b');
  assert.equal(restored.relative.toString(), '/b');
});

test('StoreFd.generate 互不相同', () => {
  assert.notEqual(StoreFd.generate(), StoreFd.generate());
});
