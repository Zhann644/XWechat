import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MockChatGateway } from '../src/app/gateway/mock-chat-gateway.js';
import { ChatStore } from '../src/app/store.js';
import { UiStore } from '../src/app/store/ui-store.js';

test('ChatStore 启动后加载会话和首条会话消息，游客不可写', async (t) => {
  const store = new ChatStore(new MockChatGateway());
  t.after(() => store.dispose());

  await store.start();

  assert.equal(store.auth.value.status, 'guest');
  assert.equal(store.connection.value.status, 'online');
  assert.equal(store.listState.value.status, 'ready');
  assert.equal(store.conversations.value.length, 5);
  assert.equal(store.activeId.value, 'design');
  assert.equal(store.activeMessageState.status, 'ready');
  assert.equal(store.activeMessageState.messages.length, 4);
  assert.equal(store.canWrite, false);
  assert.match(store.sendBlockedReason ?? '', /游客/);
  assert.equal(await store.sendMessage('游客消息'), null);
  assert.equal(await store.createGroup(), null);
});

test('登录后可以发送消息和创建群聊', async (t) => {
  const store = new ChatStore(new MockChatGateway());
  t.after(() => store.dispose());

  await store.start();
  await store.login({ email: 'demo@xwechat.local', password: 'demo' });

  assert.equal(store.auth.value.status, 'signed-in');
  assert.equal(store.canWrite, true);

  const sent = await store.sendMessage('组合测试消息');
  assert.ok(sent !== null);
  assert.equal(
    store.activeMessageState.messages.at(-1)?.text,
    '组合测试消息',
  );
  assert.equal(
    store.activeMessageState.messages.at(-1)?.status,
    'sent',
  );

  const group = await store.createGroup('测试群');
  assert.ok(group !== null);
  assert.equal(store.activeId.value, group?.id);
  assert.equal(store.activeConversation?.name, '测试群');
});

test('发送失败会把消息标成 failed 并保留发送错误', async (t) => {
  const store = new ChatStore(
    new MockChatGateway({ sendError: '网络错误' }),
  );
  t.after(() => store.dispose());

  await store.start();
  await store.login({ email: 'demo@xwechat.local', password: 'demo' });
  const result = await store.sendMessage('失败消息');

  assert.equal(result, null);
  assert.equal(store.sendError.value, '网络错误');
  const last = store.activeMessageState.messages.at(-1);
  assert.equal(last?.text, '失败消息');
  assert.equal(last?.status, 'failed');
});

test('列表与消息加载错误进入对应 state', async (t) => {
  const listStore = new ChatStore(
    new MockChatGateway({ listError: '列表错误' }),
  );
  const messageStore = new ChatStore(
    new MockChatGateway({ messagesError: '消息错误' }),
  );
  t.after(() => {
    listStore.dispose();
    messageStore.dispose();
  });

  await listStore.start();
  assert.equal(listStore.listState.value.status, 'error');
  assert.equal(listStore.listState.value.error, '列表错误');

  await messageStore.start();
  assert.equal(messageStore.activeMessageState.status, 'error');
  assert.equal(
    messageStore.activeMessageState.error,
    '消息错误',
  );
});

test('UiStore 维护模块、弹层、群页签和抽屉', () => {
  const ui = new UiStore();
  assert.equal(ui.activeModule.value, 'chats');
  assert.equal(ui.panel.value, 'none');
  assert.equal(ui.groupTab.value, 'overview');
  assert.equal(ui.sidebarOpen.value, false);

  ui.setModule('contacts');
  ui.setGroupTab('roles');
  ui.openPanel('group');
  ui.setSidebarOpen(true);

  assert.equal(ui.activeModule.value, 'contacts');
  assert.equal(ui.groupTab.value, 'roles');
  assert.equal(ui.panel.value, 'group');
  assert.equal(ui.sidebarOpen.value, true);

  ui.closePanel();
  assert.equal(ui.panel.value, 'none');
});

test('群设置按会话加载，游客只读，登录后可保存', async (t) => {
  const store = new ChatStore(new MockChatGateway());
  t.after(() => store.dispose());

  await store.start();
  const settings = await store.loadGroupSettings('design');
  assert.ok(settings !== null);
  if (settings === null) return;
  assert.equal(settings.name, 'XWechat 设计群');
  assert.equal(settings.visibility, 'private');
  assert.equal(settings.gxid, '');

  const guestSave = await store.saveGroupSettings('design', {
    ...settings,
    name: '游客改名',
  });
  assert.equal(guestSave, null);
  assert.match(store.groupSettingsError.value ?? '', /游客/);

  await store.login({ email: 'demo@xwechat.local', password: 'demo' });
  const saved = await store.saveGroupSettings('design', {
    ...settings,
    name: '新设计群',
    gxid: 'xwechat-design-01',
    visibility: 'public',
  });
  assert.ok(saved !== null);
  assert.equal(saved?.name, '新设计群');
  assert.equal(store.groupSettings.value['design']?.visibility, 'public');
  assert.equal(
    store.groupSettings.value['design']?.gxid,
    'xwechat-design-01',
  );
  assert.equal(
    store.conversations.value.find((item) => item.id === 'design')?.name,
    '新设计群',
  );
});

test('角色权限按会话加载，游客只读，登录后可保存', async (t) => {
  const store = new ChatStore(new MockChatGateway());
  t.after(() => store.dispose());

  await store.start();
  const roles = await store.loadGroupRoles('design');
  assert.ok(roles !== null);
  if (roles === null) return;
  assert.equal(roles.roles['owner']?.rank, 1000);
  assert.equal(roles.roles['admin']?.rank, 100);
  assert.equal(roles.roles['member']?.rank, 10);
  assert.equal(roles.roles['visitor']?.rank, 0);
  assert.equal(roles.roles['owner']?.permissions.length, 18);

  const guestSave = await store.saveGroupRoles('design', roles);
  assert.equal(guestSave, null);
  assert.match(store.groupRolesError.value ?? '', /游客/);

  await store.login({ email: 'demo@xwechat.local', password: 'demo' });
  const admin = roles.roles['admin'];
  assert.ok(admin !== undefined);
  if (admin === undefined) return;
  const saved = await store.saveGroupRoles('design', {
    ...roles,
    roles: {
      ...roles.roles,
      admin: {
        ...admin,
        permissions: [...admin.permissions, 'group.dissolve'],
      },
    },
  });
  assert.ok(saved !== null);
  assert.ok(
    store.groupRoles.value['design']?.roles['admin']?.permissions.includes(
      'group.dissolve',
    ),
  );
});

test('成员角色和角色创建/删除/绑定走 Store 端口', async (t) => {
  const store = new ChatStore(new MockChatGateway());
  t.after(() => store.dispose());

  await store.start();
  await store.login({ email: 'demo@xwechat.local', password: 'demo' });

  const members = await store.loadGroupMembers('design');
  assert.ok(members !== null);
  assert.equal(members?.length, 6);
  assert.equal(members?.[0]?.role, 'owner');

  const updated = await store.updateMemberRole(
    'design',
    'member-2',
    'member',
  );
  assert.equal(updated?.role, 'member');

  const created = await store.createGroupRole('design', '版主', 50);
  assert.ok(created !== null);
  assert.equal(created?.roles['版主']?.rank, 50);

  const deleted = await store.deleteGroupRole('design', '版主');
  assert.ok(deleted !== null);
  assert.equal(deleted?.roles['版主'], undefined);

  const bound = await store.updateGroupRoleBindings('design', {
    memberRole: 'admin',
    nonMemberRole: 'visitor',
    formerOwnerRole: 'member',
  });
  assert.ok(bound !== null);
  assert.equal(bound?.memberRole, 'admin');

  const denied = await store.deleteGroupRole('design', 'admin');
  assert.equal(denied, null);
  assert.match(store.groupRolesError.value ?? '', /正在被/);
});
