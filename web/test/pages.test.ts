import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Pages, Text } from '@/core/index.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';

installTheme();
installRegisteredStyles();

test('Pages 按 key 切换页面并按需创建页面', () => {
  const first = Text('第一页');
  const second = Text('第二页');
  let created = 0;
  const pages = Pages()
    .page('first', first)
    .page('second', () => {
      created += 1;
      return second;
    });
  const changed: string[] = [];
  pages.subscribePage((page) => changed.push(page));

  const parent = document.createElement('div');
  document.body.append(parent);
  pages.mount(parent);

  assert.equal(pages.currentPage, 'first');
  assert.equal(first.isMounted, true);
  assert.equal(second.isMounted, false);
  assert.equal(created, 0);
  assert.ok(pages.element.contains(first.element));
  assert.ok(first.element.classList.contains('xw-pages-panel'));
  assert.ok(first.element.classList.contains('is-active'));

  pages.select('second');
  assert.equal(pages.currentPage, 'second');
  assert.equal(first.isMounted, false);
  assert.equal(second.isMounted, true);
  assert.equal(created, 1);
  assert.ok(!pages.element.contains(first.element));
  assert.ok(pages.element.contains(second.element));
  assert.deepEqual(changed, ['second']);

  pages.select('first');
  assert.equal(pages.currentPage, 'first');
  assert.equal(second.isMounted, false);
  assert.equal(first.isMounted, true);
  assert.equal(created, 1);
  assert.deepEqual(changed, ['second', 'first']);

  pages.dispose();
  assert.equal(first.isDisposed, true);
  assert.equal(second.isDisposed, true);
  parent.remove();
});
