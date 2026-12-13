import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Signal } from '../src/signal.js';

test('Signal 只在值实际变化时通知订阅者', () => {
  const signal = new Signal(0);
  const values: number[] = [];
  signal.subscribe((value) => {
    values.push(value);
  });

  signal.value = 1;
  signal.value = 1;
  signal.update((value) => value + 1);

  assert.deepEqual(values, [1, 2]);
});

test('Signal 取消订阅后不再通知，取消函数幂等', () => {
  const signal = new Signal('a');
  let calls = 0;
  const unsubscribe = signal.subscribe(() => {
    calls += 1;
  });

  signal.value = 'b';
  unsubscribe();
  unsubscribe();
  signal.value = 'c';

  assert.equal(calls, 1);
});

test('Signal 使用 Object.is 判断相同值', () => {
  const signal = new Signal<number>(Number.NaN);
  let calls = 0;
  signal.subscribe(() => {
    calls += 1;
  });

  signal.value = Number.NaN;
  assert.equal(calls, 0);

  signal.value = 0;
  assert.equal(calls, 1);
});
