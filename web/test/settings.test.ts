import assert from 'node:assert/strict';
import { test } from 'node:test';

import './dom.js';
import {
  Dropdown,
  SegmentedControl,
  SettingRow,
  SettingsSection,
  Switch,
} from '../src/app/components/index.js';

test('Switch 使用 role=switch 并在用户操作时通知', (t) => {
  const parent = document.createElement('div');
  const changes: boolean[] = [];
  const control = Switch({ label: '桌面通知', checked: true });
  control.onChange((checked) => {
    changes.push(checked);
  });
  control.mount(parent);
  t.after(() => {
    control.dispose();
    parent.remove();
  });

  assert.equal(control.element.getAttribute('role'), 'switch');
  assert.equal(control.element.getAttribute('aria-checked'), 'true');
  assert.ok(control.element.classList.contains('is-checked'));
  assert.ok(control.element.querySelector('.xw-switch-track'));
  assert.ok(control.element.querySelector('.xw-switch-knob'));

  control.buttonElement.click();
  assert.equal(control.element.getAttribute('aria-checked'), 'false');
  assert.ok(!control.element.classList.contains('is-checked'));
  assert.deepEqual(changes, [false]);

  control.setChecked(true);
  assert.equal(control.checked, true);
  assert.equal(control.element.getAttribute('aria-checked'), 'true');
  assert.deepEqual(changes, [false]);
});

test('SegmentedControl 保持单选状态并通知值', (t) => {
  const parent = document.createElement('div');
  const changes: string[] = [];
  const control = SegmentedControl({
    label: '消息密度',
    value: 'comfortable',
    options: [
      { value: 'comfortable', label: '舒适' },
      { value: 'compact', label: '紧凑' },
      { value: 'spacious', label: '宽松' },
    ],
  });
  control.onChange((value) => {
    changes.push(value);
  });
  control.mount(parent);
  t.after(() => {
    control.dispose();
    parent.remove();
  });

  const items = [
    ...control.element.querySelectorAll<HTMLButtonElement>('.xw-segmented-item'),
  ];
  assert.equal(items.length, 3);
  assert.ok(items[0]?.classList.contains('is-active'));
  assert.equal(items[0]?.getAttribute('aria-pressed'), 'true');

  items[2]?.click();
  assert.equal(control.value, 'spacious');
  assert.ok(items[2]?.classList.contains('is-active'));
  assert.ok(!items[0]?.classList.contains('is-active'));
  assert.deepEqual(changes, ['spacious']);

  control.setValue('comfortable');
  assert.ok(items[0]?.classList.contains('is-active'));
  assert.deepEqual(changes, ['spacious']);
});

test('SettingRow 与 SettingsSection 组合标题、说明和控件', (t) => {
  const parent = document.createElement('div');
  const section = SettingsSection('通知', '控制桌面提醒。', () => {
    SettingRow({
      label: '桌面通知',
      description: '有新消息时显示系统通知。',
      control: () => Switch({ label: '桌面通知', checked: true }),
    });
  });
  section.mount(parent);
  t.after(() => {
    section.dispose();
    parent.remove();
  });

  assert.equal(
    section.element.querySelector('.xw-settings-section-title')?.textContent,
    '通知',
  );
  assert.equal(
    section.element.querySelector('.xw-settings-section-desc')?.textContent,
    '控制桌面提醒。',
  );
  assert.equal(
    section.element.querySelector('.xw-setting-label')?.textContent,
    '桌面通知',
  );
  assert.equal(
    section.element.querySelector('.xw-setting-description')?.textContent,
    '有新消息时显示系统通知。',
  );
  assert.ok(section.element.querySelector('.xw-switch'));
});

test('Dropdown 使用自定义浮层并支持任意数量选项', (t) => {
  const parent = document.createElement('div');
  const changes: string[] = [];
  const dropdown = Dropdown({
    label: '角色',
    value: 'member',
    testId: 'role-dropdown',
    options: [
      { value: 'admin', label: '管理员' },
      { value: 'member', label: '成员' },
      { value: 'visitor', label: '访客' },
    ],
  });
  dropdown.onChange((value) => {
    changes.push(value);
  });
  dropdown.mount(parent);
  t.after(() => {
    dropdown.dispose();
    parent.remove();
  });

  assert.equal(
    dropdown.element.querySelector('.xw-dropdown-value')?.textContent,
    '成员',
  );
  assert.equal(dropdown.element.getAttribute('aria-expanded'), 'false');

  dropdown.buttonElement.click();
  assert.equal(dropdown.element.getAttribute('aria-expanded'), 'true');
  const menu = document.body.querySelector(
    '[data-testid="role-dropdown-menu"]',
  );
  assert.ok(menu !== null);
  assert.equal(
    menu?.querySelectorAll('.xw-dropdown-option').length,
    3,
  );
  assert.equal(
    menu?.querySelector('[aria-selected="true"]')?.textContent,
    '成员',
  );

  document.body.querySelector<HTMLButtonElement>(
      '[data-testid="role-dropdown-option-admin"]',
    )
    ?.click();

  assert.equal(dropdown.value, 'admin');
  assert.deepEqual(changes, ['admin']);
  assert.equal(dropdown.element.getAttribute('aria-expanded'), 'false');
  assert.equal(
    document.body.querySelector('[data-testid="role-dropdown-menu"]'),
    null,
  );

  dropdown.setDisabled(true);
  assert.equal(dropdown.buttonElement.disabled, true);
  dropdown.buttonElement.click();
  assert.equal(dropdown.element.getAttribute('aria-expanded'), 'false');
});
