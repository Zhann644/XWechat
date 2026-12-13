import assert from 'node:assert/strict';
import { test } from 'node:test';

import './dom.js';
import { createEvent } from './dom.js';
import type { ChatMessage } from '../src/app/mock.js';
import { ChatStore } from '../src/app/store.js';
import {
  Composer,
  COMPOSER_MAX_HEIGHT,
} from '../src/app/components/composer.js';
import {
  ConversationList,
  EmptyState,
  MessageItem,
  TopBar,
} from '../src/app/components/index.js';

test('MessageItem 是独立元件，并区分自己和对方的消息', (t) => {
  const parent = document.createElement('div');
  const incoming: ChatMessage = {
    id: 'in-1',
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

test('ConversationList 订阅 store，复用条目并更新高亮和过滤结果', (t) => {
  const parent = document.createElement('div');
  const store = new ChatStore();
  let selected = 0;
  const list = ConversationList(store).onSelect(() => {
    selected += 1;
  });
  list.mount(parent);
  t.after(() => {
    list.dispose();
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
    list.element.querySelector('[data-testid="list-empty"]')?.textContent,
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

test('TopBar 在创建后通过 onMenu / onSettings 注册事件', (t) => {
  const parent = document.createElement('div');
  let menuClicks = 0;
  let settingsClicks = 0;
  const topbar = TopBar(new ChatStore())
    .onMenu(() => {
      menuClicks += 1;
    })
    .onSettings(() => {
      settingsClicks += 1;
    });
  topbar.mount(parent);
  t.after(() => {
    topbar.dispose();
    parent.remove();
  });

  topbar.menuButton.buttonElement.click();
  topbar.settingsButton.buttonElement.click();

  assert.equal(menuClicks, 1);
  assert.equal(settingsClicks, 1);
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
