import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Modal, Text } from '@/core/index.js';
import { App } from '@/app/app.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, query } from './helpers.js';

installTheme();
installRegisteredStyles();

test('Modal 创建即打开，关闭后释放且不能再次打开', async () => {
  const modal = Modal(Text('弹窗内容'));
  const dialog = modal.element as HTMLDialogElement;
  assert.equal(dialog.tagName, 'DIALOG');
  assert.equal(dialog.open, true);
  assert.equal(modal.isOpen, true);
  assert.ok(modal.isMounted);
  assert.ok(modal.element.classList.contains('is-open'));
  assert.ok(modal.element.querySelector('.xw-modal-panel'));
  assert.match(modal.element.textContent ?? '', /弹窗内容/);
  assert.equal('open' in modal, false);

  const close = query(modal.element, '[data-testid="modal-close"]');
  assert.equal(close.getAttribute('aria-label'), '关闭');
  click(close);
  assert.equal(modal.isOpen, false);
  assert.ok(modal.element.classList.contains('is-closing'));

  await new Promise((resolve) => setTimeout(resolve, 220));
  assert.equal(modal.isMounted, false);
  assert.equal(modal.isDisposed, true);
  assert.ok(!modal.element.classList.contains('is-closing'));

  modal.mount();
  assert.equal(modal.isMounted, false);
  modal.dispose();
});

test('Modal 使用原生 dialog 并可以通过 cancel 关闭', async () => {
  const modal = Modal(Text('弹窗内容'));
  const dialog = modal.element as HTMLDialogElement;
  assert.equal(dialog.tagName, 'DIALOG');
  assert.equal(dialog.open, true);

  dialog.dispatchEvent(new window.Event('cancel', { cancelable: true }));
  assert.equal(modal.isOpen, false);
  assert.ok(modal.element.classList.contains('is-closing'));

  await new Promise((resolve) => setTimeout(resolve, 220));
  assert.equal(dialog.open, false);
  assert.equal(modal.isDisposed, true);
});

test('设置按钮打开设置弹窗并显示 Tabs', async () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);

  click(query(root.element, '[aria-label="设置"]'));
  const panel = document.querySelector('.xw-modal.is-open');
  assert.ok(panel);
  assert.ok(panel?.querySelector('.xw-modal-panel'));
  assert.match(panel?.textContent ?? '', /设置/);

  const triggers = panel.querySelectorAll('[role="tab"]');
  assert.equal(triggers.length, 13);
  assert.equal(panel?.querySelectorAll('.xw-pages-panel').length, 1);
  assert.ok(panel?.querySelector('.xw-input'));
  assert.ok(panel?.querySelector('.xw-dropdown'));
  assert.ok(panel?.querySelector('.xw-checkbox'));
  assert.ok(panel?.querySelector('.xw-switch'));
  const dropdownTrigger = query<HTMLElement>(
    panel as HTMLElement,
    '.xw-dropdown-trigger',
  );
  click(dropdownTrigger);
  const dropdownMenu = document.querySelector('.xw-dropdown-menu.is-open');
  assert.ok(dropdownMenu);
  assert.ok(panel?.contains(dropdownMenu));
  click(dropdownTrigger);
  click(triggers[1] as HTMLElement);
  assert.ok(triggers[1]?.classList.contains('is-active'));

  click(query(panel as HTMLElement, '[data-testid="modal-close"]'));
  await new Promise((resolve) => setTimeout(resolve, 220));
  assert.ok(!document.querySelector('.xw-modal'));

  root.dispose();
  parent.remove();
});

test('根组件卸载时会释放已打开的弹窗', () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);

  click(query(root.element, '[aria-label="设置"]'));
  assert.ok(document.querySelector('.xw-modal.is-open'));

  root.dispose();
  assert.ok(!document.querySelector('.xw-modal'));
  parent.remove();
});
