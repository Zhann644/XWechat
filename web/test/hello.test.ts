import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { Hello } from '@/hello/hello.js';
import { click, query, tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('Hello World 可以挂载并响应点击', async () => {
  const root = Hello();
  const parent = document.createElement('div');
  document.body.append(parent);
  root.mount(parent);
  await tick();
  assert.match(root.element.textContent ?? '', /Hello, XWechat/);
  assert.match(root.element.textContent ?? '', /0/);
  click(query(root.element, '.xw-hello-button'));
  await tick();
  assert.match(root.element.textContent ?? '', /1/);
  root.dispose();
  parent.remove();
});
