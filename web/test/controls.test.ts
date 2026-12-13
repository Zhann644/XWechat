import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEvent } from './dom.js';
import {
  Button,
  FontWeight,
  IconButton,
  Input,
  Text,
  TextArea,
} from '../src/index.js';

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

test('IconButton 继承 Button 行为并支持图标与可访问名称', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const button = IconButton('<svg data-icon="gear"></svg>', '设置').onClick(
    () => {
      clicks += 1;
    },
  );

  button.mount(parent);

  assert.ok(button.element instanceof HTMLButtonElement);
  assert.equal(button.buttonElement.type, 'button');
  assert.match(button.element.innerHTML, /data-icon="gear"/);
  assert.equal(button.element.getAttribute('aria-label'), '设置');
  assert.equal(button.element.title, '设置');

  button.buttonElement.click();
  assert.equal(clicks, 1);

  assert.equal(button.label('打开设置'), button);
  assert.equal(button.element.getAttribute('aria-label'), '打开设置');
  assert.equal(button.element.title, '打开设置');

  assert.equal(button.icon('<svg data-icon="close"></svg>'), button);
  assert.match(button.element.innerHTML, /data-icon="close"/);

  button.label('');
  assert.equal(button.element.hasAttribute('aria-label'), false);
  assert.equal(button.element.hasAttribute('title'), false);

  button.unmount();
  button.buttonElement.click();
  assert.equal(clicks, 1);
});

test('IconButton 未传 label 时不写空的可访问名称', () => {
  const button = IconButton('<svg></svg>');

  assert.equal(button.element.hasAttribute('aria-label'), false);
  assert.equal(button.element.hasAttribute('title'), false);
  assert.equal(button.label('重试').element.getAttribute('aria-label'), '重试');
});

test('TextArea 生成 textarea，支持值、输入事件和换行内容', () => {
  const parent = document.createElement('div');
  let inputValue = '';
  let changes = 0;
  const textArea = TextArea({
    placeholder: '输入消息',
    value: '第一行',
    rows: 1,
  })
    .onInput((event) => {
      inputValue = (event.target as HTMLTextAreaElement).value;
    })
    .onChange(() => {
      changes += 1;
    });

  textArea.mount(parent);

  assert.ok(textArea.element instanceof HTMLTextAreaElement);
  assert.equal(textArea.textAreaElement.placeholder, '输入消息');
  assert.equal(String(textArea.textAreaElement.rows), '1');
  assert.equal(textArea.value, '第一行');

  textArea.value = '第一行\n第二行';
  textArea.textAreaElement.dispatchEvent(createEvent('input'));
  textArea.textAreaElement.dispatchEvent(createEvent('change'));
  assert.equal(inputValue, '第一行\n第二行');
  assert.equal(changes, 1);

  assert.equal(textArea.placeholder('新的占位符'), textArea);
  assert.equal(textArea.textAreaElement.placeholder, '新的占位符');
  textArea.unmount();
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
