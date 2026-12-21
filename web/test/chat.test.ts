import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { App } from '@/app/app.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, inputText, query, tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('聊天界面可以选择会话、搜索和发送消息', async () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);
  const element = root.element;

  assert.equal(
    element.querySelectorAll('[data-testid="chat-item"]').length,
    5,
  );
  assert.equal(
    query(element, '[data-testid="chat-title"]').textContent,
    'XWechat 设计群',
  );
  const more = query<HTMLElement>(element, '[aria-label="更多"]');
  assert.equal(more.style.borderRadius, '50%');
  assert.equal(window.getComputedStyle(more).flexShrink, '0');

  click(query(element, '[data-testid="chat-item"][data-id="web"]'));
  await tick(220);
  assert.equal(
    query(element, '[data-testid="chat-title"]').textContent,
    'Web 重写小组',
  );
  assert.equal(
    element.querySelectorAll('[data-testid="message-bubble"]').length,
    3,
  );

  const search = query<HTMLInputElement>(
    element,
    '[data-testid="chat-search"]',
  );
  inputText(search, '重写');
  assert.equal(
    element.querySelectorAll('[data-testid="chat-item"]').length,
    1,
  );
  inputText(search, '');
  assert.equal(
    element.querySelectorAll('[data-testid="chat-item"]').length,
    5,
  );

  const box = query(element, '[data-testid="composer-box"]');
  assert.ok(box.querySelector('[data-testid="composer-input"]'));
  assert.ok(box.querySelector('[data-testid="composer-send"]'));
  assert.equal(
    query<HTMLElement>(element, '[data-testid="composer-send"]').style
      .borderRadius,
    '50%',
  );
  assert.ok(
    box.querySelector('[data-testid="composer-send"] [data-icon="arrow-up"]'),
  );

  const input = query<HTMLTextAreaElement>(
    element,
    '[data-testid="composer-input"]',
  );
  inputText(input, '新消息');
  click(query(element, '[data-testid="composer-send"]'));
  assert.match(element.textContent ?? '', /新消息/);
  assert.match(
    query(element, '[data-testid="chat-item"][data-id="web"]')
      .textContent ?? '',
    /新消息/,
  );

  root.dispose();
  parent.remove();
});

test('输入框会随内容自动增高，超过上限后内部滚动', () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);
  const element = root.element;

  const input = query<HTMLTextAreaElement>(
    element,
    '[data-testid="composer-input"]',
  );
  Object.defineProperty(input, 'scrollHeight', {
    configurable: true,
    value: 100,
  });
  inputText(input, '第一行\n第二行');
  assert.equal(input.style.height, '100px');
  assert.equal(input.style.overflowY, 'hidden');

  Object.defineProperty(input, 'scrollHeight', {
    configurable: true,
    value: 180,
  });
  inputText(input, '更长的内容');
  assert.equal(input.style.height, '120px');
  assert.equal(input.style.overflowY, 'auto');

  root.dispose();
  parent.remove();
});
