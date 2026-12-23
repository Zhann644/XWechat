import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Spinner } from '@/core/index.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';

installTheme();
installRegisteredStyles();

test('Spinner 可以持续旋转并设置尺寸', () => {
  const spinner = Spinner();
  const parent = document.createElement('div');
  document.body.append(parent);
  spinner.mount(parent);

  assert.equal(spinner.element.tagName, 'SPAN');
  assert.ok(spinner.element.classList.contains('xw-spinner'));
  assert.equal(spinner.element.getAttribute('role'), 'status');
  assert.equal(spinner.element.getAttribute('aria-label'), '加载中');
  const style = document.querySelector('style[data-xw-style="spinner"]');
  assert.match(style?.textContent ?? '', /xw-spinner-rotate/);

  spinner.size(24);
  assert.equal(spinner.element.style.width, '24px');
  assert.equal(spinner.element.style.height, '24px');

  spinner.dispose();
  parent.remove();
});
