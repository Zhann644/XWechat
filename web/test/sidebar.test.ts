import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Icon } from '@/core/index.js';
import { Sidebar } from '@/app/components/sidebar/index.js';
import { ChatList } from '@/app/components/chat-list/chat-list.js';
import { ChatContent } from '@/app/components/chat-content/chat-content.js';
import { ChatState } from '@/app/state.js';
import { click, query } from './helpers.js';

test('Sidebar 拆分后仍包含导航和设置按钮', () => {
  const state = new ChatState();
  const chatcontent = ChatContent(state);
  const chatlist = ChatList(state, chatcontent);
  const sidebar = Sidebar(chatlist);
  const parent = document.createElement('div');
  document.body.append(parent);
  sidebar.mount(parent);

  assert.ok(query(sidebar.element, '[aria-label="聊天"]'));
  assert.ok(query(sidebar.element, '[aria-label="通讯录"]'));
  assert.ok(query(sidebar.element, '[aria-label="插件"]'));
  assert.ok(query(sidebar.element, '[aria-label="设置"]'));

  const chat = query(sidebar.element, '[aria-label="聊天"]');
  assert.ok(chat.classList.contains('is-selected'));
  assert.ok(!chat.classList.contains('is-primary'));
  assert.ok(
    query(sidebar.element, '[aria-label="插件"] [data-icon="plugin"]'),
  );

  const settings = Icon('settings');
  assert.ok(settings.element.querySelector('path'));
  assert.ok(!settings.element.querySelector('circle'));

  click(query(sidebar.element, '[aria-label="通讯录"]'));
  assert.equal(chatlist.currentPage, 'contacts');
  assert.equal(chatcontent.currentPage, 'design');
  assert.ok(
    query(sidebar.element, '[aria-label="通讯录"]').classList.contains(
      'is-selected',
    ),
  );
  assert.ok(!chat.classList.contains('is-selected'));

  chatlist.page('plugins');
  assert.ok(
    query(sidebar.element, '[aria-label="插件"]').classList.contains(
      'is-selected',
    ),
  );
  assert.ok(!query(sidebar.element, '[aria-label="通讯录"]').classList.contains(
    'is-selected',
  ));
  assert.equal(chatcontent.currentPage, 'design');

  sidebar.dispose();
  parent.remove();
});
