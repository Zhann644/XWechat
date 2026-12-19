import assert from 'node:assert/strict';
import test from 'node:test';
import {
  click, inputText, mountApp, query, queryAll, tick,
} from './helpers.js';
import type { AppHandle } from '@/app/app.js';

async function login(app: AppHandle): Promise<void> {
  app.controller.ui.openPanel('account');
  await tick();
  query<HTMLInputElement>(app.element, '[aria-label="邮箱"]').value = 'demo@example.com';
  query<HTMLInputElement>(app.element, '[aria-label="密码"]').value = 'secret1';
  click(query(app.element, '.xw-account-submit'));
  await tick();
  app.controller.ui.closePanel();
  await tick();
}

test('聊天主界面加载会话、切换会话并发送消息', async () => {
  const { app, parent } = await mountApp();
  try {
    assert.equal(queryAll(app.element, '[data-testid="conversation-item"]').length, 5);
    assert.equal(query(app.element, '.xw-chat-title').textContent, 'XWechat 设计群');
    assert.equal(queryAll(app.element, '[data-testid="message-bubble"]').length, 4);
    assert.equal(query<HTMLTextAreaElement>(app.element, '.xw-composer-input').disabled, true);

    click(queryAll<HTMLElement>(app.element, '[data-testid="conversation-item"]')[1]!);
    await tick();
    assert.equal(query(app.element, '.xw-chat-title').textContent, 'Web 重写小组');
    assert.equal(queryAll(app.element, '[data-testid="message-bubble"]').length, 3);

    app.controller.ui.openPanel('account');
    await tick();
    const email = query<HTMLInputElement>(app.element, '[aria-label="邮箱"]');
    const password = query<HTMLInputElement>(app.element, '[aria-label="密码"]');
    email.value = 'demo@example.com';
    password.value = 'secret1';
    click(query(app.element, '.xw-account-submit'));
    await tick();
    assert.equal(app.controller.session.auth.value.status, 'signed-in');
    app.controller.ui.closePanel();
    await tick();
    assert.equal(query<HTMLTextAreaElement>(app.element, '.xw-composer-input').disabled, false);

    const composer = query<HTMLTextAreaElement>(app.element, '.xw-composer-input');
    inputText(composer, '重构后的消息');
    click(query(app.element, '.xw-send'));
    await tick();
    assert.match(app.element.textContent ?? '', /重构后的消息/);
  } finally {
    app.dispose();
    parent.remove();
  }
});

test('搜索框加号打开二级菜单并可新建群聊', async () => {
  const { app, parent } = await mountApp();
  try {
    app.controller.ui.openPanel('account');
    await tick();
    query<HTMLInputElement>(app.element, '[aria-label="邮箱"]').value = 'demo@example.com';
    query<HTMLInputElement>(app.element, '[aria-label="密码"]').value = 'secret1';
    click(query(app.element, '.xw-account-submit'));
    await tick();
    app.controller.ui.closePanel();
    await tick();

    click(query(app.element, '[data-testid="sidebar-add"]'));
    await tick();
    click(query(document, '[data-testid="sidebar-add-create"]'));
    await tick(10);
    assert.equal(app.controller.chat.conversations.value.length, 6);
    assert.equal(app.controller.chat.activeConversation?.name, '新群聊');
  } finally {
    app.dispose();
    parent.remove();
  }
});

test('设置弹窗分页、搜索直达控件且状态同步', async () => {
  const { app, parent } = await mountApp();
  try {
    app.controller.ui.openPanel('settings');
    await tick();
    assert.ok(query(app.element, '[data-testid="settings-modal"]'));
    assert.equal(queryAll(app.element, '[data-testid^="settings-page-"]').length, 5);
    const search = query<HTMLInputElement>(app.element, '[aria-label="搜索设置"]');
    inputText(search, '已读');
    await tick();
    assert.match(query(app.element, '.xw-settings-search-path').textContent ?? '', /消息/);
    const switches = queryAll<HTMLButtonElement>(app.element, '.xw-switch');
    assert.equal(switches.length, 1);
    click(switches[0]!);
    assert.equal(app.controller.settings.readReceipts.value, false);
    app.controller.ui.closePanel();
    await tick();
    assert.equal(query(app.element, '[data-testid="settings-modal"]').classList.contains('is-open'), false);
  } finally {
    app.dispose();
    parent.remove();
  }
});

test('群信息弹窗有角色、成员、邀请和申请', async () => {
  const { app, parent } = await mountApp();
  try {
    app.controller.ui.setGroupTab('roles');
    app.controller.ui.openPanel('group');
    await tick(20);
    const modal = query(app.element, '[data-testid="group-modal"]');
    assert.equal(
      queryAll(query(modal, '.xw-group-nav'), '[data-testid^="group-tab-"]').length,
      6,
    );
    assert.equal(queryAll(modal, '[data-testid^="role-item-"]').length, 4);
    assert.equal(queryAll(modal, '.xw-switch').length, 18);
    click(query(modal, '[data-testid="role-item-admin"]'));
    await tick();
    assert.equal(query(modal, '.xw-role-title').textContent, '管理员');

    click(query(modal, '[data-testid="group-tab-members"]'));
    await tick();
    assert.ok(query(modal, '[data-testid^="member-role-"]'));

    click(query(modal, '[data-testid="group-tab-invites"]'));
    await tick();
    assert.match(modal.textContent ?? '', /7K2Q/);

    click(query(modal, '[data-testid="group-tab-applications"]'));
    await tick();
    assert.match(modal.textContent ?? '', /前端界面设计/);
  } finally {
    app.dispose();
    parent.remove();
  }
});

test('加入群聊弹窗校验邀请码', async () => {
  const { app, parent } = await mountApp();
  try {
    click(query(app.element, '[data-testid="sidebar-add"]'));
    await tick();
    click(query(document, '[data-testid="sidebar-add-join"]'));
    await tick();
    assert.ok(query(document, '[data-testid="join-group-modal"]'));
    const input = query<HTMLInputElement>(document, '[aria-label="邀请码"]');
    inputText(input, 'XW-DES-7K2Q');
    click(query(document, '.xw-join-submit'));
    await tick();
    assert.match(query(document, '.xw-join-status').textContent ?? '', /已提交/);
    app.controller.ui.closePanel();
    await tick();
  } finally {
    app.dispose();
    parent.remove();
  }
});

test('角色权限可保存、可新建和删除', async () => {
  const { app, parent } = await mountApp();
  try {
    await login(app);
    app.controller.ui.setGroupTab('roles');
    app.controller.ui.openPanel('group');
    await tick(20);
    const modal = query(app.element, '[data-testid="group-modal"]');
    click(query(modal, '[data-testid="role-item-member"]'));
    await tick();
    click(query(modal, '[aria-label="发送消息"]'));
    click(query(modal, '[data-testid="group-roles-save"]'));
    await tick(10);
    const member = app.controller.group.roles.value['design']?.roles['member'];
    assert.equal(member?.permissions.includes('messages.write'), false);

    query<HTMLInputElement>(modal, '[aria-label="新角色名称"]').value = '编辑';
    query<HTMLInputElement>(modal, '[aria-label="新角色等级"]').value = '50';
    click(query(modal, '.xw-role-create .xw-editor-primary'));
    await tick(10);
    assert.ok(query(modal, '[data-testid="role-item-编辑"]'));

    click(query(modal, '[data-testid="role-delete"]'));
    await tick(10);
    assert.equal(modal.querySelector('[data-testid="role-item-编辑"]'), null);
  } finally {
    app.dispose();
    parent.remove();
  }
});
