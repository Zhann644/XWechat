import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Tabs, Text } from '@/core/index.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, query } from './helpers.js';

installTheme();
installRegisteredStyles();

test('Tabs 左侧文字分页可以切换右侧内容', () => {
  const tabs = Tabs()
    .tab('常规', Text('常规内容'))
    .tab('安全', Text('安全内容'));
  const parent = document.createElement('div');
  document.body.append(parent);
  tabs.mount(parent);
  const element = tabs.element;

  const triggers = element.querySelectorAll('.xw-tabs-trigger');
  const panels = element.querySelectorAll('.xw-tabs-panel');
  assert.equal(triggers.length, 2);
  assert.equal(panels.length, 2);
  assert.equal(tabs.activeIndex, 0);
  assert.ok(triggers[0]?.classList.contains('is-active'));
  assert.ok(panels[0]?.classList.contains('is-active'));
  assert.ok(!triggers[1]?.classList.contains('is-active'));
  assert.ok(!panels[1]?.classList.contains('is-active'));

  click(query(element, '[role="tab"]:nth-of-type(2)'));
  assert.equal(tabs.activeIndex, 1);
  assert.ok(!triggers[0]?.classList.contains('is-active'));
  assert.ok(triggers[1]?.classList.contains('is-active'));
  assert.ok(!panels[0]?.classList.contains('is-active'));
  assert.ok(panels[1]?.classList.contains('is-active'));

  tabs.select(0);
  assert.equal(tabs.activeIndex, 0);
  assert.ok(triggers[0]?.classList.contains('is-active'));
  assert.ok(panels[0]?.classList.contains('is-active'));

  tabs.dispose();
  parent.remove();
});
