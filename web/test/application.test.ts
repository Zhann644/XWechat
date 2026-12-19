import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { App } from '@/app/app.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, query, tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('应用入口可以挂载并响应按钮', async () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);
  await tick();
  assert.match(root.element.textContent ?? '', /Hello World/);
  assert.match(root.element.textContent ?? '', /Count: 0/);
  click(query(root.element, '.xw-button'));
  await tick();
  assert.match(root.element.textContent ?? '', /Count: 1/);
  root.dispose();
  parent.remove();
});
