import assert from 'node:assert/strict';
import { test } from 'node:test';

import './dom.js';
import { createEvent, createKeyboardEvent } from './dom.js';
import { createApp, type AppHandle } from '../src/app/app.js';

function mountApp(): {
  app: AppHandle;
  parent: HTMLDivElement;
} {
  const parent = document.createElement('div');
  document.body.append(parent);
  const app = createApp();
  app.mount(parent);
  return { app, parent };
}

function query<T extends Element = HTMLElement>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  assert.ok(element !== null, `找不到元素：${selector}`);
  return element;
}

function queryAll(root: ParentNode, selector: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(selector)];
}

function typeInto(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  input.value = value;
  input.dispatchEvent(createEvent('input'));
}

test('应用能挂载并渲染顶部栏、会话栏、聊天区和输入区', (t) => {
  const { app, parent } = mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  assert.equal(appElement.getAttribute('data-testid'), 'app');
  assert.ok(appElement.classList.contains('xw-app'));
  assert.equal(app.element.parentElement, parent);

  const topbar = query(appElement, '[data-testid="topbar"]');
  assert.equal(topbar.getAttribute('role'), 'banner');
  assert.equal(query(appElement, '.xw-brand-name').textContent, 'XWechat');
  assert.equal(
    query(appElement, '[data-testid="status-label"]').textContent,
    '已连接',
  );
  assert.equal(
    query(appElement, '.xw-status-dot').getAttribute('data-status'),
    'local',
  );
  const settingsButton = query(
    appElement,
    '[data-testid="settings-button"]',
  );
  const menuButton = query(
    appElement,
    '[data-testid="menu-button"]',
  );
  assert.equal(settingsButton.getAttribute('aria-label'), '打开设置');
  assert.equal(menuButton.getAttribute('aria-label'), '打开会话列表');
  assert.ok(query(appElement, '[data-testid="new-group-button"]'));

  assert.ok(query(appElement, '[data-testid="sidebar"]'));
  assert.ok(query(appElement, '[data-testid="chat"]'));
  assert.ok(query(appElement, '[data-testid="messages"]'));
  assert.ok(query(appElement, '[data-testid="composer"]'));

  assert.equal(
    queryAll(appElement, '[data-testid="conversation-item"]').length,
    5,
  );
  assert.equal(
    query(appElement, '.xw-unread-badge').style.display,
    'inline-flex',
  );
  assert.ok(
    query(
      appElement,
      '[data-testid="conversation-item"]',
    ).classList.contains('is-active'),
  );
  assert.equal(
    query(appElement, '[data-testid="chat-title"]').textContent,
    'XWechat 设计群',
  );
  assert.ok(
    queryAll(appElement, '[data-testid="message-bubble"]').length >= 3,
  );
});

test('切换会话会更新标题和高亮，空会话显示空状态且按钮聚焦输入框', (t) => {
  const { app, parent } = mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  const weekend = queryAll(
    appElement,
    '[data-testid="conversation-item"]',
  ).find((item) => item.textContent?.includes('周末爬山'));
  assert.ok(weekend !== undefined);
  weekend.click();

  assert.equal(
    query(appElement, '[data-testid="chat-title"]').textContent,
    '周末爬山',
  );
  assert.ok(
    query(appElement, '[data-testid="messages"]').classList.contains(
      'is-empty',
    ),
  );

  const active = query(
    appElement,
    '[data-testid="conversation-item"].is-active',
  );
  assert.match(active.textContent ?? '', /周末爬山/);

  const empty = query(appElement, '[data-testid="empty-state"]');
  assert.equal(query(empty, '.xw-empty-title').textContent, '还没有消息');

  const input = query<HTMLTextAreaElement>(
    appElement,
    '[data-testid="composer-input"]',
  );
  query<HTMLButtonElement>(empty, '[data-testid="empty-action"]').click();
  assert.equal(document.activeElement, input);
});

test('搜索框按会话名和消息正文过滤会话列表', (t) => {
  const { app, parent } = mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  const search = query<HTMLInputElement>(
    appElement,
    '[data-testid="search-input"]',
  );
  const list = query(appElement, '[data-testid="conversation-list"]');

  typeInto(search, '爬山');
  assert.equal(
    queryAll(list, '[data-testid="conversation-item"]').length,
    1,
  );
  assert.match(list.textContent ?? '', /周末爬山/);

  typeInto(search, '空状态');
  assert.equal(
    queryAll(list, '[data-testid="conversation-item"]').length,
    1,
  );
  assert.match(list.textContent ?? '', /XWechat 设计群/);

  typeInto(search, '不存在');
  assert.equal(
    queryAll(list, '[data-testid="conversation-item"]').length,
    0,
  );
  assert.equal(
    query(list, '[data-testid="list-empty"]').textContent,
    '没有匹配的会话',
  );
});

test('发送按钮和 Enter 发送，Shift+Enter 保留输入', (t) => {
  const { app, parent } = mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  const input = query<HTMLTextAreaElement>(
    appElement,
    '[data-testid="composer-input"]',
  );
  const send = query<HTMLButtonElement>(
    appElement,
    '[data-testid="send-button"]',
  );

  assert.equal(send.disabled, true);
  assert.ok(
    query(appElement, '[data-testid="composer"]').contains(send),
  );

  typeInto(input, '界面已经接上来了');
  assert.equal(send.disabled, false);
  send.click();

  assert.equal(input.value, '');
  assert.equal(send.disabled, true);
  assert.ok(
    queryAll(appElement, '[data-testid="message-bubble"]').some(
      (bubble) => bubble.textContent === '界面已经接上来了',
    ),
  );
  assert.match(
    query(appElement, '[data-testid="conversation-list"]').textContent ?? '',
    /我：界面已经接上来了/,
  );

  typeInto(input, '第一行');
  input.dispatchEvent(
    createKeyboardEvent('keydown', { key: 'Enter', shiftKey: true }),
  );
  assert.equal(input.value, '第一行');
  assert.equal(
    queryAll(appElement, '[data-testid="message-bubble"]').some(
      (bubble) => bubble.textContent === '第一行',
    ),
    false,
  );

  typeInto(input, '键盘也能发送');
  input.dispatchEvent(createKeyboardEvent('keydown', { key: 'Enter' }));
  assert.ok(
    queryAll(appElement, '[data-testid="message-bubble"]').some(
      (bubble) => bubble.textContent === '键盘也能发送',
    ),
  );
  assert.equal(input.value, '');
});

test('新建群会新增空会话，并在发送第一条消息后离开空状态', (t) => {
  const { app, parent } = mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  const list = query(appElement, '[data-testid="conversation-list"]');
  const before = queryAll(
    list,
    '[data-testid="conversation-item"]',
  ).length;

  query<HTMLButtonElement>(
    appElement,
    '[data-testid="new-group-button"]',
  ).click();

  assert.equal(
    queryAll(list, '[data-testid="conversation-item"]').length,
    before + 1,
  );
  assert.match(
    query(appElement, '[data-testid="chat-title"]').textContent ?? '',
    /未命名群聊/,
  );
  assert.ok(query(appElement, '[data-testid="empty-state"]'));

  const input = query<HTMLTextAreaElement>(
    appElement,
    '[data-testid="composer-input"]',
  );
  assert.equal(document.activeElement, input);

  typeInto(input, '新群第一条消息');
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="send-button"]',
  ).click();

  assert.equal(
    queryAll(appElement, '[data-testid="empty-state"]').length,
    0,
  );
  assert.ok(
    queryAll(appElement, '[data-testid="message-bubble"]').some(
      (bubble) => bubble.textContent === '新群第一条消息',
    ),
  );
});

test('设置弹窗和窄屏抽屉可以打开、关闭并响应 Escape', (t) => {
  const { app, parent } = mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  const settings = query<HTMLButtonElement>(
    appElement,
    '[data-testid="settings-button"]',
  );
  const panel = query(appElement, '[data-testid="settings-panel"]');
  const closeButton = panel.querySelector<HTMLButtonElement>(
    '[aria-label="关闭设置"]',
  );
  assert.ok(closeButton !== null);

  assert.ok(panel.classList.contains('is-hidden'));
  assert.equal(panel.style.display, 'none');
  assert.equal(panel.hasAttribute('inert'), true);
  settings.click();
  assert.equal(settings.getAttribute('aria-expanded'), 'true');
  assert.equal(panel.classList.contains('is-hidden'), false);
  assert.equal(panel.getAttribute('aria-hidden'), 'false');
  assert.equal(panel.style.display, 'flex');
  assert.equal(panel.hasAttribute('inert'), false);
  assert.ok(panel.querySelector('.xw-settings-dialog'));
  assert.equal(document.activeElement, closeButton);

  panel.click();
  assert.equal(settings.getAttribute('aria-expanded'), 'false');
  assert.ok(panel.classList.contains('is-hidden'));
  assert.equal(panel.hasAttribute('inert'), true);
  assert.equal(document.activeElement, settings);

  settings.click();
  assert.equal(panel.style.display, 'flex');
  assert.equal(document.activeElement, closeButton);
  document.dispatchEvent(createKeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(settings.getAttribute('aria-expanded'), 'false');
  assert.ok(panel.classList.contains('is-hidden'));
  assert.equal(panel.style.display, 'none');
  assert.equal(panel.hasAttribute('inert'), true);
  assert.equal(document.activeElement, settings);

  const menu = query<HTMLButtonElement>(
    appElement,
    '[data-testid="menu-button"]',
  );
  const backdrop = query(
    appElement,
    '[data-testid="drawer-backdrop"]',
  );
  assert.equal(menu.getAttribute('aria-expanded'), 'false');
  assert.equal(backdrop.style.display, 'none');
  menu.click();
  assert.equal(menu.getAttribute('aria-expanded'), 'true');
  assert.ok(appElement.classList.contains('is-sidebar-open'));
  assert.equal(backdrop.style.display, 'block');

  backdrop.click();
  assert.equal(menu.getAttribute('aria-expanded'), 'false');
  assert.equal(appElement.classList.contains('is-sidebar-open'), false);
  assert.equal(backdrop.style.display, 'none');
});

test('dispose 会清空动态列表与根节点', (t) => {
  const { app, parent } = mountApp();
  const appElement = app.element;
  assert.ok(parent.contains(appElement));
  assert.ok(appElement.querySelector('[data-testid="conversation-item"]'));

  app.dispose();
  assert.equal(parent.children.length, 0);

  parent.remove();
  t.diagnostic('dispose 后没有残留根节点');
});
