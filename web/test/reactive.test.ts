import assert from 'node:assert/strict';
import { test } from 'node:test';

import './dom.js';
import { Column, Signal, Text } from '../src/index.js';

test('Text 函数内容创建时计算一次并自动随 Signal 更新', () => {
  const parent = document.createElement('div');
  const count = new Signal(0);
  let evaluations = 0;
  const text = Text(() => {
    evaluations += 1;
    return `当前计数: ${count.value}`;
  });

  assert.equal(evaluations, 1);
  assert.equal(text.element.textContent, '当前计数: 0');

  text.mount(parent);
  count.value = 1;
  assert.equal(text.element.textContent, '当前计数: 1');

  count.update((value) => value + 1);
  assert.equal(text.element.textContent, '当前计数: 2');
});

test('Text 可以同时绑定多个 Signal', () => {
  const parent = document.createElement('div');
  const left = new Signal(1);
  const right = new Signal(2);
  const text = Text(() => `${left.value}-${right.value}`);
  text.mount(parent);

  left.value = 3;
  assert.equal(text.element.textContent, '3-2');

  right.value = 4;
  assert.equal(text.element.textContent, '3-4');
});

test('Text unmount 后停止更新，重新 mount 恢复订阅', () => {
  const parent = document.createElement('div');
  const count = new Signal(0);
  const text = Text(() => `count: ${count.value}`);
  text.mount(parent);

  count.value = 1;
  assert.equal(text.element.textContent, 'count: 1');

  text.unmount();
  count.value = 2;
  assert.equal(text.element.textContent, 'count: 1');

  text.mount(parent);
  assert.equal(text.element.textContent, 'count: 2');

  count.value = 3;
  assert.equal(text.element.textContent, 'count: 3');
});

test('嵌套 Text 随父元件卸载/重挂载管理订阅', () => {
  const parent = document.createElement('div');
  const count = new Signal(0);
  const page = Column(() => {
    Text(() => `count: ${count.value}`);
  });
  const text = page.element.querySelector('span');
  assert.ok(text);

  page.mount(parent);
  count.value = 1;
  assert.equal(text.textContent, 'count: 1');

  page.unmount();
  count.value = 2;
  assert.equal(text.textContent, 'count: 1');

  page.mount(parent);
  assert.equal(text.textContent, 'count: 2');

  count.value = 3;
  assert.equal(text.textContent, 'count: 3');
});

test('Text dispose 后不再更新', () => {
  const parent = document.createElement('div');
  const count = new Signal(0);
  const text = Text(() => `count: ${count.value}`);
  text.mount(parent);
  const element = text.element;

  text.dispose();
  count.value = 1;
  count.value = 2;

  assert.equal(element.textContent, 'count: 0');
  assert.equal(text.isDisposed, true);
});
