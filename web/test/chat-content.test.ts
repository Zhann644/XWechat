import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { ChatContent } from '@/app/components/chat-content/chat-content.js';
import { ChatState } from '@/app/state.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { query, tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('聊天内容区按群聊 gid 切换', async () => {
  const state = new ChatState();
  const content = ChatContent(state);
  const parent = document.createElement('div');
  document.body.append(parent);
  content.mount(parent);
  const element = content.element;
  const pagesElement = query<HTMLElement>(element, '.xw-pages');
  assert.equal(
    pagesElement.style.getPropertyValue('--xw-pages-leave-y'),
    '-4px',
  );
  assert.equal(
    pagesElement.style.getPropertyValue('--xw-pages-enter-y'),
    '4px',
  );

  assert.equal(content.currentPage, 'design');
  assert.equal(
    query(element, '[data-testid="chat-title"]').textContent,
    'XWechat 设计群',
  );
  assert.equal(
    element.querySelectorAll('[data-testid="message-bubble"]').length,
    4,
  );

  state.select('web');
  content.page('web');
  assert.equal(content.currentPage, 'web');
  assert.equal(
    query(element, '[data-testid="chat-title"]').textContent,
    'XWechat 设计群',
  );
  await tick(220);
  assert.equal(
    query(element, '[data-testid="chat-title"]').textContent,
    'Web 重写小组',
  );
  assert.equal(
    element.querySelectorAll('[data-testid="message-bubble"]').length,
    3,
  );

  state.select('design');
  content.page('design');
  assert.equal(content.currentPage, 'design');
  assert.equal(
    query(element, '[data-testid="chat-title"]').textContent,
    'Web 重写小组',
  );
  await tick(220);
  assert.equal(
    query(element, '[data-testid="chat-title"]').textContent,
    'XWechat 设计群',
  );
  assert.equal(
    element.querySelectorAll('[data-testid="message-bubble"]').length,
    4,
  );

  content.dispose();
  parent.remove();
});
