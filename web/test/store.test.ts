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
