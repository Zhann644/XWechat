import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { ICON_NAMES, Icon, IconButton } from '@/core/index.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click } from './helpers.js';

installTheme();
installRegisteredStyles();

test('Icon 支持所有已注册图标', () => {
  for (const name of ICON_NAMES) {
    const icon = Icon(name);
    assert.ok(icon.element.querySelector('svg'));
    assert.equal(icon.element.getAttribute('data-icon'), name);
    icon.dispose();
  }
});

test('IconButton 带标签、图标和点击回调', () => {
  let clicks = 0;
  const button = IconButton('plus', '新增').variant('primary');
  button.onClick(() => {
    clicks += 1;
  });
  const parent = document.createElement('div');
  document.body.append(parent);
  button.mount(parent);

  assert.equal(button.element.getAttribute('aria-label'), '新增');
  assert.equal(button.element.getAttribute('title'), '新增');
  assert.ok(button.element.querySelector('.xw-icon svg'));
  assert.ok(button.element.classList.contains('is-primary'));

  click(button.element);
  assert.equal(clicks, 1);

  button.variant('danger');
  assert.ok(button.element.classList.contains('is-danger'));
  button.size(40).iconSize(20);
  assert.equal(button.element.style.getPropertyValue('--xw-icon-button-size'), '40px');
  const svg = button.element.querySelector('svg');
  assert.ok(svg);
  assert.equal(svg?.getAttribute('width'), '20');
  button.setDisabled(true);
  assert.equal(button.buttonElement.disabled, true);

  button.dispose();
  parent.remove();
});
