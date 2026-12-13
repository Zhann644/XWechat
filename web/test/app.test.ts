import assert from 'node:assert/strict';
import { test } from 'node:test';

import './dom.js';
import { createEvent, createKeyboardEvent } from './dom.js';
import { createApp, type AppHandle } from '../src/app/app.js';
import {
  MockChatGateway,
  type MockChatGatewayOptions,
} from '../src/app/gateway/mock-chat-gateway.js';
import type { MockSeed } from '../src/app/mock.js';

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

interface MountedApp {
  readonly app: AppHandle;
  readonly parent: HTMLDivElement;
}

async function mountApp(
  options: MockChatGatewayOptions = {},
): Promise<MountedApp> {
  const parent = document.createElement('div');
  document.body.append(parent);
  const app = createApp({ gateway: new MockChatGateway(options) });
  app.mount(parent);
  await app.ready;
  await tick();
  return { app, parent };
}

async function signIn(app: AppHandle): Promise<void> {
  await app.store.login({ email: 'demo@xwechat.local', password: 'demo' });
  await tick();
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

const EMPTY_SEED: MockSeed = {
  conversations: [],
  messagesByConversation: {},
};

test('启动后渲染导航、会话和聊天，游客默认只读', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  assert.equal(appElement.getAttribute('data-testid'), 'app');
  assert.equal(appElement.querySelector('[data-testid="topbar"]'), null);
  assert.equal(
    query(appElement, '[data-testid="rail"]').getAttribute('role'),
    'navigation',
  );
  assert.equal(
    query(appElement, '[data-testid="rail-chats"]').getAttribute(
      'aria-pressed',
    ),
    'true',
  );
  assert.ok(query(appElement, '[data-testid="rail-contacts"]'));
  assert.ok(query(appElement, '[data-testid="rail-plugins"]'));
  assert.ok(query(appElement, '[data-testid="rail-account"]'));

  assert.equal(app.store.auth.value.status, 'guest');
  assert.equal(app.store.connection.value.status, 'online');
  assert.equal(app.store.listState.value.status, 'ready');
  assert.equal(
    queryAll(appElement, '[data-testid="conversation-item"]').length,
    5,
  );
  assert.equal(
    query(appElement, '[data-testid="chat-title"]').textContent,
    'XWechat 设计群',
  );
  assert.equal(
    queryAll(appElement, '[data-testid="message-bubble"]').length,
    4,
  );
  assert.equal(
    query(appElement, '[data-testid="connection-banner"]').style.display,
    'none',
  );

  const composer = query<HTMLTextAreaElement>(
    appElement,
    '[data-testid="composer-input"]',
  );
  assert.equal(composer.disabled, true);
  assert.match(composer.placeholder, /游客/);
  assert.equal(
    query<HTMLButtonElement>(
      appElement,
      '[data-testid="new-group-button"]',
    ).disabled,
    true,
  );
});

test('登录后解锁输入和新建群，并更新账号面板状态', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  query<HTMLButtonElement>(appElement, '[data-testid="rail-account"]').click();
  const panel = query(appElement, '[data-testid="account-panel"]');
  assert.equal(panel.style.display, 'flex');
  assert.equal(app.ui.panel.value, 'account');
  assert.equal(
    query(panel, '[data-testid="account-mode-login"]').textContent,
    '登录',
  );
  assert.ok(query(panel, '[data-testid="account-email"]'));
  assert.ok(query(panel, '[data-testid="account-password"]'));

  const email = query<HTMLInputElement>(
    panel,
    '[data-testid="account-email"]',
  );
  const password = query<HTMLInputElement>(
    panel,
    '[data-testid="account-password"]',
  );
  email.value = 'demo@xwechat.local';
  password.value = 'demo123';
  query<HTMLButtonElement>(
    panel,
    '[data-testid="account-submit"]',
  ).click();
  await tick();

  assert.equal(app.store.auth.value.status, 'signed-in');
  assert.equal(
    query(appElement, '.xw-auth-form').style.display,
    'none',
  );
  assert.equal(
    query<HTMLTextAreaElement>(
      appElement,
      '[data-testid="composer-input"]',
    ).disabled,
    false,
  );
  assert.equal(
    query<HTMLButtonElement>(
      appElement,
      '[data-testid="new-group-button"]',
    ).disabled,
    false,
  );
  const logout = query<HTMLButtonElement>(
    panel,
    '[data-testid="account-logout"]',
  );
  assert.equal(document.activeElement, logout);

  logout.click();
  await tick();
  assert.equal(app.store.auth.value.status, 'signed-out');
  assert.equal(
    document.activeElement,
    query(panel, '[data-testid="account-email"]'),
  );
});

test('账号表单校验、注册模式和登录错误态', async (t) => {
  const failed = await mountApp({ loginError: '邮箱或密码错误' });
  const registered = await mountApp();
  t.after(() => {
    failed.app.dispose();
    failed.parent.remove();
    registered.app.dispose();
    registered.parent.remove();
  });

  const failedPanel = query(
    failed.app.element,
    '[data-testid="account-panel"]',
  );
  query(
    failed.app.element,
    '[data-testid="rail-account"]',
  ).click();
  query<HTMLButtonElement>(
    failedPanel,
    '[data-testid="account-submit"]',
  ).click();
  assert.equal(
    query(failedPanel, '[data-testid="account-error"]').textContent,
    '请填写邮箱。',
  );

  query<HTMLInputElement>(
    failedPanel,
    '[data-testid="account-email"]',
  ).value = 'demo@xwechat.local';
  query<HTMLInputElement>(
    failedPanel,
    '[data-testid="account-password"]',
  ).value = 'demo123';
  query<HTMLButtonElement>(
    failedPanel,
    '[data-testid="account-submit"]',
  ).click();
  await tick();
  assert.equal(failed.app.store.auth.value.status, 'error');
  assert.equal(
    query(failedPanel, '[data-testid="account-error"]').textContent,
    '邮箱或密码错误',
  );
  assert.equal(
    query(failedPanel, '.xw-auth-form').style.display,
    'flex',
  );

  const registerPanel = query(
    registered.app.element,
    '[data-testid="account-panel"]',
  );
  query(
    registered.app.element,
    '[data-testid="rail-account"]',
  ).click();
  query<HTMLButtonElement>(
    registerPanel,
    '[data-testid="account-mode-register"]',
  ).click();
  assert.equal(
    query(registerPanel, '[data-testid="account-display-name"]')
      .parentElement?.style.display,
    'flex',
  );
  query<HTMLInputElement>(
    registerPanel,
    '[data-testid="account-display-name"]',
  ).value = '新同学';
  query<HTMLInputElement>(
    registerPanel,
    '[data-testid="account-email"]',
  ).value = 'new@xwechat.local';
  query<HTMLInputElement>(
    registerPanel,
    '[data-testid="account-password"]',
  ).value = 'demo123';
  query<HTMLButtonElement>(
    registerPanel,
    '[data-testid="account-submit"]',
  ).click();
  await tick();
  assert.equal(registered.app.store.auth.value.status, 'signed-in');
  assert.equal(
    registered.app.store.auth.value.session?.displayName,
    '新同学',
  );
});

test('切换会话加载消息，空会话显示空状态且 CTA 聚焦输入框', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });
  await signIn(app);

  const appElement = app.element;
  const weekend = queryAll(
    appElement,
    '[data-testid="conversation-item"]',
  ).find((item) => item.textContent?.includes('周末爬山'));
  assert.ok(weekend !== undefined);
  weekend.click();
  await tick();

  assert.equal(app.store.activeId.value, 'weekend');
  assert.equal(
    query(appElement, '[data-testid="chat-title"]').textContent,
    '周末爬山',
  );
  assert.equal(
    queryAll(appElement, '[data-testid="message-bubble"]').length,
    0,
  );
  const empty = query(appElement, '[data-testid="empty-state"]');
  assert.equal(query(empty, '.xw-empty-title').textContent, '还没有消息');

  const input = query<HTMLTextAreaElement>(
    appElement,
    '[data-testid="composer-input"]',
  );
  query<HTMLButtonElement>(empty, '[data-testid="empty-action"]').click();
  assert.equal(document.activeElement, input);
});

test('搜索按会话名和摘要过滤，并区分搜索空态', async (t) => {
  const { app, parent } = await mountApp();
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

  typeInto(search, '不存在');
  assert.equal(
    queryAll(list, '[data-testid="conversation-item"]').length,
    0,
  );
  assert.equal(
    query(list, '[data-testid="list-no-results"]').textContent,
    '没有匹配的会话',
  );
});

test('登录后发送按钮、Enter 和 Shift+Enter 的行为', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });
  await signIn(app);

  const appElement = app.element;
  const input = query<HTMLTextAreaElement>(
    appElement,
    '[data-testid="composer-input"]',
  );
  const send = query<HTMLButtonElement>(
    appElement,
    '[data-testid="send-button"]',
  );

  typeInto(input, '界面已经接上来了');
  assert.equal(send.disabled, false);
  send.click();
  await tick();
  assert.equal(input.value, '');
  assert.equal(send.disabled, true);
  assert.ok(
    queryAll(appElement, '[data-testid="message-bubble"]').some(
      (bubble) => bubble.textContent === '界面已经接上来了',
    ),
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

  typeInto(input, '键盘发送');
  input.dispatchEvent(createKeyboardEvent('keydown', { key: 'Enter' }));
  await tick();
  assert.ok(
    queryAll(appElement, '[data-testid="message-bubble"]').some(
      (bubble) => bubble.textContent === '键盘发送',
    ),
  );
  assert.equal(input.value, '');
});

test('发送失败保留失败消息并可重试', async (t) => {
  const { app, parent } = await mountApp({ sendError: '网络错误' });
  t.after(() => {
    app.dispose();
    parent.remove();
  });
  await signIn(app);

  const appElement = app.element;
  const input = query<HTMLTextAreaElement>(
    appElement,
    '[data-testid="composer-input"]',
  );
  typeInto(input, '失败消息');
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="send-button"]',
  ).click();
  await tick();

  assert.equal(app.store.sendError.value, '网络错误');
  assert.equal(
    queryAll(appElement, '.xw-message.is-failed').length,
    1,
  );
  assert.equal(
    query(appElement, '.xw-message-retry').textContent,
    '重试',
  );
});

test('新建群在登录后可用，并进入空会话', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });
  await signIn(app);

  const appElement = app.element;
  const list = query(appElement, '[data-testid="conversation-list"]');
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="new-group-button"]',
  ).click();
  await tick();

  assert.equal(
    queryAll(list, '[data-testid="conversation-item"]').length,
    6,
  );
  assert.match(
    query(appElement, '[data-testid="chat-title"]').textContent ?? '',
    /未命名群聊/,
  );
  assert.ok(query(appElement, '[data-testid="empty-state"]'));
});

test('设置、账号和群信息弹窗互斥，并保留焦点归还', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  const settings = query<HTMLButtonElement>(
    appElement,
    '[data-testid="settings-button"]',
  );
  const settingsPanel = query(
    appElement,
    '[data-testid="settings-panel"]',
  );

  settings.click();
  assert.equal(app.ui.panel.value, 'settings');
  assert.equal(settingsPanel.style.display, 'flex');
  assert.equal(
    document.activeElement?.getAttribute('aria-label'),
    '关闭设置',
  );
  assert.deepEqual(
    queryAll(settingsPanel, '.xw-settings-page-tab').map(
      (item) => item.textContent,
    ),
    ['通知', '消息', '外观', '连接', '关于'],
  );
  const notificationSwitch = query<HTMLButtonElement>(
    settingsPanel,
    '.xw-switch',
  );
  assert.equal(app.settings.desktopNotifications.value, true);
  notificationSwitch.click();
  assert.equal(app.settings.desktopNotifications.value, false);

  query<HTMLButtonElement>(
    settingsPanel,
    '[data-testid="settings-page-appearance"]',
  ).click();
  const densityItems = queryAll(
    settingsPanel,
    '.xw-segmented-item',
  );
  densityItems[1]?.click();
  assert.equal(app.settings.density.value, 'compact');
  assert.ok(appElement.classList.contains('xw-compact'));

  const settingsSearch = query<HTMLInputElement>(
    settingsPanel,
    '[data-testid="settings-search-input"]',
  );
  typeInto(settingsSearch, '声音');
  const result = query(
    settingsPanel,
    '[data-testid="settings-result-messageSound"]',
  );
  assert.match(
    result.textContent ?? '',
    /设置 \/ 通知 \/ 消息声音/,
  );
  const soundSwitch = query<HTMLButtonElement>(result, '.xw-switch');
  assert.equal(app.settings.messageSound.value, true);
  soundSwitch.click();
  assert.equal(app.settings.messageSound.value, false);
  assert.equal(settingsSearch.value, '声音');
  assert.equal(app.ui.panel.value, 'settings');

  typeInto(settingsSearch, '');
  assert.equal(
    settingsPanel.querySelector(
      '[data-testid="settings-result-messageSound"]',
    ),
    null,
  );
  assert.equal(
    query(
      settingsPanel,
      '[data-testid="settings-page-content-appearance"]',
    ).style.display,
    'flex',
  );
  document.dispatchEvent(createKeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(app.ui.panel.value, 'none');
  assert.equal(document.activeElement, settings);

  query<HTMLButtonElement>(appElement, '[data-testid="rail-account"]').click();
  const accountPanel = query(appElement, '[data-testid="account-panel"]');
  assert.equal(app.ui.panel.value, 'account');
  assert.equal(accountPanel.style.display, 'flex');
  assert.equal(settingsPanel.style.display, 'none');
  document.dispatchEvent(createKeyboardEvent('keydown', { key: 'Escape' }));

  query<HTMLButtonElement>(
    appElement,
    '[data-testid="chat-info-button"]',
  ).click();
  const groupPanel = query(appElement, '[data-testid="group-panel"]');
  assert.equal(app.ui.panel.value, 'group');
  assert.equal(groupPanel.style.display, 'flex');
  assert.equal(
    query(groupPanel, '.xw-group-layout').style.alignItems,
    'stretch',
  );
  assert.equal(
    query(groupPanel, '.xw-group-subtitle').textContent,
    '群信息与权限',
  );
  assert.ok(query(groupPanel, '[data-testid="group-tab-roles"]'));

  query<HTMLButtonElement>(
    groupPanel,
    '[data-testid="group-tab-roles"]',
  ).click();
  await tick();
  assert.equal(app.ui.groupTab.value, 'roles');
  assert.ok(query(groupPanel, '[data-testid="role-item-admin"]'));
  assert.equal(
    queryAll(groupPanel, '[data-testid^="role-item-"]').length,
    4,
  );
  assert.equal(
    query<HTMLButtonElement>(
      groupPanel,
      '[data-testid="group-permission-messages.write"]',
    ).disabled,
    true,
  );

  query<HTMLButtonElement>(
    groupPanel,
    '[data-testid="group-tab-invites"]',
  ).click();
  await tick();
  assert.equal(
    queryAll(groupPanel, '[data-testid^="group-invite-"]').length,
    2,
  );
  assert.match(groupPanel.textContent ?? '', /7K2Q/);

  query<HTMLButtonElement>(
    groupPanel,
    '[data-testid="group-tab-applications"]',
  ).click();
  await tick();
  assert.equal(
    queryAll(
      groupPanel,
      '[data-testid^="group-application-"]',
    ).length,
    3,
  );
  assert.match(groupPanel.textContent ?? '', /前端界面设计/);
  document.dispatchEvent(createKeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(app.ui.panel.value, 'none');
  assert.equal(
    document.activeElement,
    query(appElement, '[data-testid="chat-info-button"]'),
  );
});

test('通讯录和插件通过 ModuleHost 切换占位页，窄屏抽屉可关闭', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  query<HTMLButtonElement>(appElement, '[data-testid="rail-contacts"]').click();
  assert.equal(app.ui.activeModule.value, 'contacts');
  assert.equal(
    query(appElement, '[data-testid="module-contacts"]').style.display,
    'flex',
  );
  assert.equal(
    query(appElement, '[data-testid="chat"]').style.display,
    'none',
  );

  query<HTMLButtonElement>(appElement, '[data-testid="rail-plugins"]').click();
  assert.equal(
    query(appElement, '[data-testid="module-plugins"]').style.display,
    'flex',
  );

  query<HTMLButtonElement>(appElement, '[data-testid="rail-chats"]').click();
  assert.equal(app.ui.activeModule.value, 'chats');
  assert.equal(
    query(appElement, '[data-testid="chat"]').style.display,
    'flex',
  );

  query<HTMLButtonElement>(appElement, '[data-testid="rail-chats"]').click();
  const backdrop = query(
    appElement,
    '[data-testid="drawer-backdrop"]',
  );
  assert.ok(appElement.classList.contains('is-sidebar-open'));
  assert.equal(backdrop.getAttribute('aria-hidden'), 'false');
  backdrop.click();
  assert.equal(appElement.classList.contains('is-sidebar-open'), false);
  assert.equal(backdrop.getAttribute('aria-hidden'), 'true');
});

test('列表加载失败显示错误和重试入口', async (t) => {
  const { app, parent } = await mountApp({ listError: '列表加载失败' });
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  assert.equal(app.store.listState.value.status, 'error');
  assert.equal(app.store.listState.value.error, '列表加载失败');
  assert.equal(
    query(appElement, '[data-testid="list-error"]').textContent,
    '会话列表加载失败列表加载失败重试',
  );
  assert.ok(query(appElement, '[data-testid="list-retry"]'));
});

test('消息加载失败显示重试空态', async (t) => {
  const { app, parent } = await mountApp({
    messagesError: '消息加载失败',
  });
  t.after(() => {
    app.dispose();
    parent.remove();
  });

  const appElement = app.element;
  assert.equal(app.store.activeMessageState.status, 'error');
  assert.equal(
    query(appElement, '.xw-empty-title').textContent,
    '消息加载失败',
  );
  assert.match(
    appElement.querySelector('[data-testid="empty-state"]')?.textContent ?? '',
    /重新加载/,
  );
});

test('空会话列表与离线连接状态', async (t) => {
  const empty = await mountApp({ seed: EMPTY_SEED });
  const offline = await mountApp({ connectError: '无法连接' });
  t.after(() => {
    empty.app.dispose();
    empty.parent.remove();
    offline.app.dispose();
    offline.parent.remove();
  });

  assert.equal(empty.app.store.listState.value.status, 'ready');
  assert.equal(
    query(empty.app.element, '[data-testid="list-empty"]').textContent,
    '还没有群聊',
  );
  assert.equal(empty.app.store.activeId.value, null);

  assert.equal(offline.app.store.connection.value.status, 'offline');
  const banner = query(
    offline.app.element,
    '[data-testid="connection-banner"]',
  );
  assert.equal(banner.style.display, 'flex');
  assert.match(banner.textContent ?? '', /已断开/);
});

test('dispose 清空界面并释放 store', async (t) => {
  const { app, parent } = await mountApp();
  const appElement = app.element;
  assert.ok(parent.contains(appElement));

  app.dispose();
  assert.equal(parent.children.length, 0);
  parent.remove();
  t.diagnostic('dispose 后没有残留根节点');
});

test('群设置支持编辑保存，游客保持只读', async (t) => {
  const guest = await mountApp();
  const signed = await mountApp();
  t.after(() => {
    guest.app.dispose();
    guest.parent.remove();
    signed.app.dispose();
    signed.parent.remove();
  });

  query<HTMLButtonElement>(
    guest.app.element,
    '[data-testid="chat-info-button"]',
  ).click();
  query<HTMLButtonElement>(
    guest.app.element,
    '[data-testid="group-tab-settings"]',
  ).click();
  await tick();

  const guestName = query<HTMLInputElement>(
    guest.app.element,
    '[data-testid="group-settings-name"]',
  );
  assert.equal(guestName.disabled, true);
  assert.equal(
    query<HTMLButtonElement>(
      guest.app.element,
      '[data-testid="group-settings-save"]',
    ).disabled,
    true,
  );
  assert.match(
    query(guest.app.element, '.xw-group-settings-status').textContent ?? '',
    /游客/,
  );

  await signIn(signed.app);
  const appElement = signed.app.element;
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="chat-info-button"]',
  ).click();
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-tab-settings"]',
  ).click();
  await tick();

  const name = query<HTMLInputElement>(
    appElement,
    '[data-testid="group-settings-name"]',
  );
  const gxid = query<HTMLInputElement>(
    appElement,
    '[data-testid="group-settings-gxid"]',
  );
  assert.equal(name.disabled, false);
  typeInto(name, '设计协作群');
  typeInto(gxid, 'xwechat-design-01');

  queryAll(
    query(appElement, '[data-testid="group-settings-visibility"]'),
    '.xw-segmented-item',
  )[1]?.click();

  const save = query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-settings-save"]',
  );
  assert.equal(save.disabled, false);
  save.click();
  await tick();

  assert.equal(
    query(appElement, '.xw-group-settings-status').textContent,
    '已保存',
  );
  assert.equal(
    query(appElement, '[data-testid="chat-title"]').textContent,
    '设计协作群',
  );
  assert.equal(
    signed.app.store.conversations.value.find(
      (item) => item.id === 'design',
    )?.name,
    '设计协作群',
  );
  assert.equal(
    signed.app.store.groupSettings.value['design']?.visibility,
    'public',
  );
  assert.equal(
    signed.app.store.groupSettings.value['design']?.gxid,
    'xwechat-design-01',
  );
});

test('角色权限支持选择角色、编辑权限并保存', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });
  await signIn(app);

  const appElement = app.element;
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="chat-info-button"]',
  ).click();
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-tab-roles"]',
  ).click();
  await tick();

  const panel = query(appElement, '[data-testid="group-panel"]');
  assert.equal(
    queryAll(panel, '[data-testid^="group-permission-"]').length,
    18,
  );
  assert.ok(query(panel, '[data-testid="role-item-owner"]'));
  assert.ok(query(panel, '[data-testid="role-item-admin"]'));

  const permission = query<HTMLButtonElement>(
    panel,
    '[data-testid="group-permission-group.dissolve"]',
  );
  assert.equal(permission.disabled, false);
  permission.click();

  const save = query<HTMLButtonElement>(
    panel,
    '[data-testid="group-roles-save"]',
  );
  assert.equal(save.disabled, false);
  save.click();
  await tick();

  assert.equal(
    query(panel, '.xw-group-settings-status').textContent,
    '已保存',
  );
  assert.ok(
    app.store.groupRoles.value['design']?.roles['admin']?.permissions.includes(
      'group.dissolve',
    ),
  );

  query<HTMLButtonElement>(
    panel,
    '[data-testid="role-item-member"]',
  ).click();
  assert.ok(
    query(panel, '[data-testid="role-item-member"]').classList.contains(
      'is-active',
    ),
  );
  assert.ok(
    query(panel, '[data-testid="group-role-rank"]'),
  );
});

test('成员列表可以给成员切换角色', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });
  await signIn(app);

  const appElement = app.element;
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="chat-info-button"]',
  ).click();
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-tab-members"]',
  ).click();
  await tick();

  const rows = queryAll(appElement, '[data-testid^="group-member-"]');
  assert.equal(rows.length, 6);
  assert.ok(
    query(appElement, '[data-testid="group-member-me"]').textContent,
  );
  assert.match(
    query(appElement, '[data-testid="group-member-me"]').textContent ?? '',
    /群主/,
  );

  const selector = query<HTMLButtonElement>(
    appElement,
    '[data-testid="member-role-member-2"]',
  );
  selector.click();
  query<HTMLButtonElement>(
    document.body,
    '[data-testid="member-role-member-2-option-member"]',
  ).click();
  await tick();

  assert.equal(
    app.store.groupMembers.value['design']?.find(
      (member) => member.userId === 'member-2',
    )?.role,
    'member',
  );
});

test('角色可以新建、删除和切换默认绑定，使用中的角色不可删除', async (t) => {
  const { app, parent } = await mountApp();
  t.after(() => {
    app.dispose();
    parent.remove();
  });
  await signIn(app);

  const appElement = app.element;
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="chat-info-button"]',
  ).click();
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-tab-roles"]',
  ).click();
  await tick();

  assert.equal(
    query<HTMLButtonElement>(
      appElement,
      '[data-testid="group-role-delete"]',
    ).disabled,
    true,
  );

  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-role-create"]',
  ).click();
  query<HTMLInputElement>(
    appElement,
    '[data-testid="group-role-create-name"]',
  ).value = '版主';
  query<HTMLInputElement>(
    appElement,
    '[data-testid="group-role-create-rank"]',
  ).value = '50';
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-role-create-submit"]',
  ).click();
  await tick();

  assert.ok(
    query(appElement, '[data-testid="role-item-版主"]'),
  );
  assert.ok(
    Object.prototype.hasOwnProperty.call(
      app.store.groupRoles.value['design']?.roles,
      '版主',
    ),
  );

  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-role-delete"]',
  ).click();
  await tick();
  assert.equal(
    app.store.groupRoles.value['design']?.roles['版主'],
    undefined,
  );

  query<HTMLButtonElement>(
    appElement,
    '[data-testid="role-item-admin"]',
  ).click();
  const binding = query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-role-binding-member-role"]',
  );
  binding.click();
  query<HTMLButtonElement>(
    document.body,
    '[data-testid="group-role-binding-member-role-option-admin"]',
  ).click();
  query<HTMLButtonElement>(
    appElement,
    '[data-testid="group-roles-save"]',
  ).click();
  await tick();

  assert.equal(
    app.store.groupRoles.value['design']?.memberRole,
    'admin',
  );
});
