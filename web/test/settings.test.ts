import assert from 'node:assert/strict';
import { test } from 'node:test';

import './dom.js';
import {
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
  assert.equal(items.length, 2);
  assert.ok(items[0]?.classList.contains('is-active'));
  assert.equal(items[0]?.getAttribute('aria-pressed'), 'true');

  items[1]?.click();
  assert.equal(control.value, 'compact');
  assert.ok(items[1]?.classList.contains('is-active'));
  assert.ok(!items[0]?.classList.contains('is-active'));
  assert.deepEqual(changes, ['compact']);

  control.setValue('comfortable');
  assert.ok(items[0]?.classList.contains('is-active'));
  assert.deepEqual(changes, ['compact']);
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
