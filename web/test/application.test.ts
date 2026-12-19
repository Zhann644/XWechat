import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { App } from '@/app/app.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, query } from './helpers.js';

installTheme();
installRegisteredStyles();

test('应用入口可以挂载按钮', () => {
  const root = App();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);
  assert.match(root.element.textContent ?? '', /Click Me/);
  click(query(root.element, '.xw-button'));
  root.dispose();
  parent.remove();
});
