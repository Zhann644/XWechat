import assert from 'node:assert/strict';
import { test } from 'node:test';

import './dom.js';
import { createEvent } from './dom.js';
import type { ChatMessage } from '../src/app/model/index.js';
import { MockChatGateway } from '../src/app/gateway/mock-chat-gateway.js';
import { ChatStore } from '../src/app/store.js';
import {
  Composer,
  COMPOSER_MAX_HEIGHT,
} from '../src/app/components/composer.js';
import {
  AppRail,
  ConversationList,
  EmptyState,
  MessageItem,
} from '../src/app/components/index.js';

test('MessageItem 是独立元件，并区分自己和对方的消息', (t) => {
  const parent = document.createElement('div');
  const incoming: ChatMessage = {
    id: 'in-1',
    conversationId: 'c1',
    status: 'sent',
    authorId: 'lin',
    authorName: '林一',
    initials: '林',
    text: '你好',
    time: '10:24',
    mine: false,
  };
  const outgoing: ChatMessage = {
    ...incoming,
    id: 'out-1',
    authorName: '我',
    initials: '我',
    text: '收到',
    mine: true,
  };

  const incomingItem = MessageItem(incoming);
  const outgoingItem = MessageItem(outgoing);
  incomingItem.mount(parent);
  outgoingItem.mount(parent);
  t.after(() => {
    incomingItem.dispose();
    outgoingItem.dispose();
    parent.remove();
  });

  assert.ok(incomingItem.element.classList.contains('xw-message'));
  assert.equal(incomingItem.element.style.alignItems, 'flex-start');
  assert.equal(
    incomingItem.element.querySelector('.xw-message-author')?.textContent,
    '林一',
  );
  assert.equal(
    incomingItem.element.querySelector('[data-testid="message-bubble"]')
      ?.textContent,
    '你好',
  );
  assert.equal(
    outgoingItem.element.querySelector('[data-testid="message-bubble"]')
      ?.textContent,
    '收到',
  );
  assert.ok(outgoingItem.element.classList.contains('is-mine'));
  assert.equal(outgoingItem.element.style.flexDirection, 'row-reverse');
});

test('ConversationList 订阅 store，复用条目并更新高亮和过滤结果', async (t) => {
  const parent = document.createElement('div');
  const store = new ChatStore(new MockChatGateway());
  await store.start();
  let selected = 0;
  const list = ConversationList(store).onSelect(() => {
    selected += 1;
  });
  list.mount(parent);
  t.after(() => {
    list.dispose();
    store.dispose();
    parent.remove();
  });

  const items = (): HTMLElement[] => [
    ...list.element.querySelectorAll<HTMLElement>(
      '[data-testid="conversation-item"]',
    ),
  ];

  assert.equal(items().length, 5);
  assert.ok(items()[0]?.classList.contains('is-active'));

  const weekend = items().find((item) =>
    item.textContent?.includes('周末爬山'),
  );
  assert.ok(weekend !== undefined);
  weekend.click();

  assert.equal(store.activeId.value, 'weekend');
  assert.match(
    list.element.querySelector('.xw-conversation.is-active')?.textContent ?? '',
    /周末爬山/,
  );
  assert.equal(selected, 1);

  store.setQuery('爬山');
  assert.equal(items().length, 1);
  assert.match(items()[0]?.textContent ?? '', /周末爬山/);

  store.setQuery('不存在');
  assert.equal(items().length, 0);
  assert.equal(
    list.element.querySelector('[data-testid="list-no-results"]')?.textContent,
    '没有匹配的会话',
  );
});

test('Composer 自动增高，到最大高度后改为内部滚动', (t) => {
  const parent = document.createElement('div');
  const composer = Composer().onSend(() => {});
  composer.mount(parent);
  t.after(() => {
    composer.dispose();
    parent.remove();
  });

  const input = composer.element.querySelector<HTMLTextAreaElement>(
    '[data-testid="composer-input"]',
  );
  assert.ok(input !== null);

  Object.defineProperty(input, 'scrollHeight', {
    configurable: true,
    get: () => 220,
  });
  input.value = '第一行\n第二行\n第三行';
  input.dispatchEvent(createEvent('input'));

  assert.equal(input.style.height, `${COMPOSER_MAX_HEIGHT}px`);
  assert.equal(input.style.overflowY, 'auto');

  Object.defineProperty(input, 'scrollHeight', {
    configurable: true,
    get: () => 100,
  });
  input.value = '两行\n内容';
  input.dispatchEvent(createEvent('input'));

  assert.equal(input.style.height, '102px');
  assert.equal(input.style.overflowY, 'hidden');
});

test('AppRail 在创建后通过 onXxx 注册事件并更新选中态', (t) => {
  const parent = document.createElement('div');
  let chats = 0;
  let contacts = 0;
  let plugins = 0;
  let settings = 0;
  let account = 0;
  const rail = AppRail()
    .onChats(() => {
      chats += 1;
    })
    .onContacts(() => {
      contacts += 1;
    })
    .onPlugins(() => {
      plugins += 1;
    })
    .onSettings(() => {
      settings += 1;
    })
    .onAccount(() => {
      account += 1;
    });
  rail.mount(parent);
  t.after(() => {
    rail.dispose();
    parent.remove();
  });

  const click = (testId: string): void => {
    const button = rail.element.querySelector<HTMLButtonElement>(
      `[data-testid="${testId}"]`,
    );
    assert.ok(button !== null);
    button.click();
  };

  click('rail-chats');
  click('rail-contacts');
  click('rail-plugins');
  click('settings-button');
  click('rail-account');

  assert.equal(chats, 1);
  assert.equal(contacts, 1);
  assert.equal(plugins, 1);
  assert.equal(settings, 1);
  assert.equal(account, 1);

  rail.setActive('contacts');
  assert.equal(
    rail.element
      .querySelector('[data-testid="rail-contacts"]')
      ?.getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(
    rail.element
      .querySelector('[data-testid="rail-chats"]')
      ?.getAttribute('aria-pressed'),
    'false',
  );
});

test('EmptyState 封装图标、文案和可选操作按钮', (t) => {
  const parent = document.createElement('div');
  let clicks = 0;
  const empty = EmptyState({
    title: '还没有消息',
    description: '发送第一条消息。',
    actionLabel: '开始',
  }).onAction(() => {
    clicks += 1;
  });
  empty.mount(parent);
  t.after(() => {
    empty.dispose();
    parent.remove();
  });

  assert.equal(
    empty.element.querySelector('.xw-empty-title')?.textContent,
    '还没有消息',
  );
  assert.equal(
    empty.element.querySelector('.xw-empty-desc')?.textContent,
    '发送第一条消息。',
  );
  empty.element
    .querySelector<HTMLButtonElement>('[data-testid="empty-action"]')
    ?.click();
  assert.equal(clicks, 1);

  const withoutAction = EmptyState({
    title: '空',
    description: '没有操作',
  });
  withoutAction.mount(parent);
  assert.equal(
    withoutAction.element.querySelector('[data-testid="empty-action"]'),
    null,
  );
  withoutAction.dispose();
});
