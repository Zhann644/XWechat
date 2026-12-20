import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Icon } from '@/core/index.js';
import { Sidebar } from '@/app/components/sidebar/index.js';
import { query } from './helpers.js';

test('Sidebar 拆分后仍包含导航和设置按钮', () => {
  const sidebar = Sidebar();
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

  sidebar.dispose();
  parent.remove();
});
