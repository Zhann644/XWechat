import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import {
  Checkbox,
  Dropdown,
  Menu,
  MenuItem,
  Switch,
  Text,
} from '@/core/index.js';
import { installRegisteredStyles } from '@/core/style.js';
import { installTheme } from '@/ui/theme.js';
import { click, query, tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('Menu 可以纵向排列菜单项', () => {
  const menu = Menu(MenuItem('复制'), MenuItem('粘贴'), Text('分隔'));
  const parent = document.createElement('div');
  document.body.append(parent);
  menu.mount(parent);
  const element = menu.element;

  assert.equal(element.getAttribute('role'), 'menu');
  assert.equal(element.querySelectorAll('[role="menuitem"]').length, 2);

  let selected = false;
  const item = query<HTMLElement>(element, '[role="menuitem"]');
  item.addEventListener('click', () => {
    selected = true;
  });
  click(item);
  assert.equal(selected, true);

  menu.dispose();
  parent.remove();
});

test('Dropdown 支持选项、选中值和点击外部关闭', async () => {
  const dropdown = Dropdown()
    .placeholder('请选择主题')
    .item('深色', 'dark')
    .item('浅色', 'light');
  let changed = '';
  dropdown.onChange((value) => {
    changed = value;
  });

  const parent = document.createElement('div');
  document.body.append(parent);
  dropdown.mount(parent);
  const element = dropdown.element;
  const trigger = query<HTMLElement>(element, '.xw-dropdown-trigger');
  const menu = query<HTMLElement>(element, '.xw-dropdown-menu');

  assert.match(trigger.textContent ?? '', /请选择主题/);
  assert.equal(element.classList.contains('is-open'), false);

  click(trigger);
  assert.equal(dropdown.isOpen, true);
  assert.ok(element.classList.contains('is-open'));
  assert.ok(document.body.contains(menu));
  assert.ok(menu.classList.contains('is-open'));
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');

  const items = menu.querySelectorAll('[role="menuitem"]');
  assert.equal(items.length, 2);
  click(items[0] as HTMLElement);
  assert.equal(dropdown.value, 'dark');
  assert.equal(changed, 'dark');
  assert.equal(dropdown.isOpen, false);
  assert.ok(menu.classList.contains('is-closing'));
  await tick(220);
  assert.ok(element.contains(menu));
  assert.ok(!menu.classList.contains('is-closing'));
  assert.match(trigger.textContent ?? '', /深色/);
  assert.ok(items[0]?.classList.contains('is-selected'));

  click(trigger);
  click(items[1] as HTMLElement);
  assert.equal(dropdown.value, 'light');
  assert.equal(changed, 'light');
  await tick(220);

  click(trigger);
  const outside = document.createElement('div');
  document.body.append(outside);
  click(outside);
  assert.equal(dropdown.isOpen, false);
  await tick(220);
  assert.ok(element.contains(menu));

  dropdown.value = 'dark';
  assert.match(trigger.textContent ?? '', /深色/);

  outside.remove();
  dropdown.dispose();
  parent.remove();
});

test('Dropdown 根据空间选择弹出方向并避免超出视口', () => {
  const dropdown = Dropdown().item('A', 'a');
  const parent = document.createElement('div');
  document.body.append(parent);
  dropdown.mount(parent);

  const element = dropdown.element;
  const trigger = query<HTMLElement>(element, '.xw-dropdown-trigger');
  const menu = query<HTMLElement>(element, '.xw-dropdown-menu');
  Object.defineProperty(menu, 'offsetWidth', {
    configurable: true,
    value: 200,
  });
  Object.defineProperty(menu, 'offsetHeight', {
    configurable: true,
    value: 200,
  });

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  Object.defineProperty(trigger, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: viewportWidth - 60,
      y: viewportHeight - 44,
      top: viewportHeight - 44,
      right: viewportWidth + 40,
      bottom: viewportHeight - 10,
      left: viewportWidth - 60,
      width: 100,
      height: 34,
      toJSON: () => ({}),
    }),
  });

  click(trigger);
  assert.equal(menu.getAttribute('data-direction'), 'up');
  assert.equal(
    menu.style.left,
    `${Math.max(8, viewportWidth - 200 - 8)}px`,
  );
  assert.ok(parseFloat(menu.style.top) >= 8);

  dropdown.dispose();
  parent.remove();
});

test('Checkbox 和 Switch 支持 checked 与 onChange', () => {
  const checkbox = Checkbox();
  const switchControl = Switch();
  let checkboxChanged = false;
  let switchChanged = false;
  checkbox.onChange((checked) => {
    checkboxChanged = checked;
  });
  switchControl.onChange((checked) => {
    switchChanged = checked;
  });

  const parent = document.createElement('div');
  document.body.append(parent);
  checkbox.mount(parent);
  switchControl.mount(parent);

  assert.equal(checkbox.checked, false);
  assert.equal(switchControl.checked, false);

  click(query(checkbox.element, '.xw-checkbox-input'));
  assert.equal(checkbox.checked, true);
  assert.equal(checkboxChanged, true);

  click(query(switchControl.element, '.xw-switch-input'));
  assert.equal(switchControl.checked, true);
  assert.equal(switchChanged, true);

  checkbox.checked = false;
  switchControl.checked = false;
  assert.equal(checkbox.checked, false);
  assert.equal(switchControl.checked, false);

  checkbox.dispose();
  switchControl.dispose();
  parent.remove();
});
