import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { ChatList } from '@/app/components/chat-list/chat-list.js';
import { ChatContent } from '@/app/components/chat-content/chat-content.js';
import { ChatState } from '@/app/state.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, query, tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('聊天列表可以在页面之间切换', async () => {
  const state = new ChatState();
  const content = ChatContent(state);
  const list = ChatList(state, content);
  const parent = document.createElement('div');
  document.body.append(parent);
  list.mount(parent);
  const element = list.element;
  const search = query<HTMLInputElement>(
    element,
    '[data-testid="chat-search"]',
  );

  assert.equal(
    query(element, '[data-testid="chat-list-title"]').textContent,
    '聊天',
  );
  assert.equal(
    element.querySelectorAll('[data-testid="chat-item"]').length,
    5,
  );

  state.query.value = '重写';
  assert.equal(search.value, '重写');
  assert.equal(
    element.querySelectorAll('[data-testid="chat-item"]').length,
    1,
  );

  list.page('contacts');
  assert.equal(list.currentPage, 'contacts');
  assert.equal(content.currentPage, 'design');
  assert.equal(state.query.value, '重写');
  await tick(220);
  assert.equal(
    element.querySelectorAll('[data-testid="chat-item"]').length,
    0,
  );

  list.page('plugins');
  assert.equal(list.currentPage, 'plugins');
  assert.equal(content.currentPage, 'design');

  list.page('chats');
  assert.equal(list.currentPage, 'chats');
  assert.equal(state.query.value, '');
  await tick(220);
  assert.equal(search.value, '');
  assert.equal(
    query(element, '[data-testid="chat-list-title"]').textContent,
    '聊天',
  );
  assert.equal(
    element.querySelectorAll('[data-testid="chat-item"]').length,
    5,
  );

  click(query(element, '[data-testid="chat-item"][data-id="web"]'));
  assert.equal(content.currentPage, 'web');

  list.dispose();
  parent.remove();
});
