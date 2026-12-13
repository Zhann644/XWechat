import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEvent } from './dom.js';
import { Component } from '../src/component.js';
import { Button } from '../src/components/button.js';
import { Input } from '../src/components/input.js';
import { Text } from '../src/components/text.js';

test('Button 生成 HTMLButtonElement 并触发 onClick', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const button = new Button({
    label: '保存',
    className: 'primary',
    onClick: () => {
      clicks += 1;
    },
  });

  button.mount(parent);

  assert.ok(button.element instanceof HTMLButtonElement);
  assert.equal(button.element.textContent, '保存');
  assert.equal(button.buttonElement.type, 'button');
  assert.ok(button.buttonElement.classList.contains('primary'));

  button.element.click();
  assert.equal(clicks, 1);

  button.unmount();
  button.element.click();
  assert.equal(clicks, 1);
});

test('重复 mount/unmount Button 不会重复绑定监听', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const button = new Button({
    label: '点击',
    onClick: () => {
      clicks += 1;
    },
  });

  button.mount(parent);
  button.mount(parent);
  button.element.click();
  assert.equal(clicks, 1);

  button.unmount();
  button.unmount();
  button.mount(parent);
  button.mount(parent);
  button.element.click();
  assert.equal(clicks, 2);
  assert.equal(parent.childNodes.length, 1);
});

test('Input 生成 HTMLInputElement 并触发 onInput', () => {
  const parent = document.createElement('div');
  let received = '';
  const input = new Input({
    value: 'init',
    placeholder: '输入名字',
    onInput: (event) => {
      received = (event.target as HTMLInputElement).value;
    },
  });

  input.mount(parent);

  assert.ok(input.element instanceof HTMLInputElement);
  assert.equal(input.value, 'init');
  assert.equal(input.inputElement.placeholder, '输入名字');
  assert.equal(input.inputElement.type, 'text');

  input.inputElement.value = 'next';
  input.inputElement.dispatchEvent(createEvent('input'));
  assert.equal(received, 'next');
  assert.equal(input.value, 'next');

  input.value = 'set';
  assert.equal(input.inputElement.value, 'set');

  input.unmount();
  input.inputElement.value = 'after';
  input.inputElement.dispatchEvent(createEvent('input'));
  assert.equal(received, 'next');
});

test('Text 生成 span 或指定标签并支持更新文本', () => {
  const text = new Text('hello');

  assert.ok(text.element instanceof HTMLSpanElement);
  assert.equal(text.text, 'hello');

  text.text = 'world';
  assert.equal(text.element.textContent, 'world');

  const title = new Text({ tag: 'h2', text: 'Title', className: 'title' });
  assert.equal(title.element.tagName, 'H2');
  assert.ok(title.element.classList.contains('title'));
});

test('组合控件随父元件挂载/卸载，事件不重复绑定', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const output = new Text({ text: '' });
  const input = new Input({ value: 'Ada' });
  const button = new Button({
    label: '打招呼',
    onClick: () => {
      clicks += 1;
      output.text = `${input.value}:${clicks}`;
    },
  });
  const card = new Component({
    tag: 'section',
    children: [input, button, output],
  });

  card.mount(parent);
  assert.equal(input.isMounted, true);
  assert.equal(button.isMounted, true);

  button.element.click();
  assert.equal(output.text, 'Ada:1');

  card.unmount();
  assert.equal(button.isMounted, false);
  button.element.click();
  assert.equal(output.text, 'Ada:1');

  card.mount(parent);
  button.element.click();
  assert.equal(output.text, 'Ada:2');
});
