import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEvent } from './dom.js';
import { Button, FontWeight, Input, Text } from '../src/index.js';

test('Button 生成 HTMLButtonElement，onClick 链式替换旧监听', () => {
  const parent = document.createElement('div');
  let first = 0;
  let second = 0;
  const button = Button('保存')
    .onClick(() => {
      first += 1;
    })
    .onClick(() => {
      second += 1;
    });

  button.mount(parent);

  assert.ok(button.element instanceof HTMLButtonElement);
  assert.equal(button.element.textContent, '保存');
  assert.equal(button.buttonElement.type, 'button');

  button.buttonElement.click();
  assert.equal(first, 0);
  assert.equal(second, 1);

  button.unmount();
  button.buttonElement.click();
  assert.equal(second, 1);
});

test('Input 生成 HTMLInputElement 并触发 onInput/onChange', () => {
  const parent = document.createElement('div');
  let inputValue = '';
  let changes = 0;
  const input = Input({ placeholder: '名字', value: 'Ada' })
    .onInput((event) => {
      inputValue = (event.target as HTMLInputElement).value;
    })
    .onChange(() => {
      changes += 1;
    });

  input.mount(parent);

  assert.ok(input.element instanceof HTMLInputElement);
  assert.equal(input.inputElement.placeholder, '名字');
  assert.equal(input.inputElement.type, 'text');
  assert.equal(input.value, 'Ada');

  input.value = 'Grace';
  input.inputElement.dispatchEvent(createEvent('input'));
  input.inputElement.dispatchEvent(createEvent('change'));
  assert.equal(inputValue, 'Grace');
  assert.equal(changes, 1);

  input.unmount();
  input.inputElement.dispatchEvent(createEvent('input'));
  input.inputElement.dispatchEvent(createEvent('change'));
  assert.equal(inputValue, 'Grace');
  assert.equal(changes, 1);
});

test('Input 接受字符串作为 placeholder 简写', () => {
  const input = Input('请输入');

  assert.equal(input.inputElement.placeholder, '请输入');
  assert.equal(input.placeholder('更新后的占位符'), input);
  assert.equal(input.inputElement.placeholder, '更新后的占位符');
});

test('Text 支持链式字体修饰符和内容更新', () => {
  const text = Text('hello')
    .fontSize(24)
    .fontWeight(FontWeight.Bold)
    .fontColor('red');

  assert.ok(text.element instanceof HTMLSpanElement);
  assert.equal(text.element.style.fontSize, '24px');
  assert.equal(text.element.style.fontWeight, 'bold');

  text.text('world');
  assert.equal(text.element.textContent, 'world');
});
