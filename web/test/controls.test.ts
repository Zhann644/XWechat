import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { installRegisteredStyles } from '../src/core/style.js';
import { installTheme } from '../src/ui/theme.js';
import { Dropdown } from '../src/app/ui/controls.js';
import { tick } from './helpers.js';

installTheme();
installRegisteredStyles();

test('自定义下拉框打开选项、选择并关闭', async () => {
  const dropdown = Dropdown({
    label: '角色',
    value: 'member',
    testId: 'test-dropdown',
    options: [
      { value: 'admin', label: '管理员' },
      { value: 'member', label: '成员' },
    ],
  });
  dropdown.mount(document.body);
  let selected = '';
  dropdown.onChange((value) => { selected = value; });
  dropdown.buttonElement.click();
  await tick();
  assert.ok(document.querySelector('[data-testid="test-dropdown-menu"]'));
  const admin = document.querySelector<HTMLButtonElement>('[data-testid="test-dropdown-option-admin"]');
  assert.ok(admin);
  admin.click();
  await tick();
  assert.equal(selected, 'admin');
  assert.equal(dropdown.value, 'admin');
  assert.equal(document.querySelector('[data-testid="test-dropdown-menu"]'), null);
  dropdown.dispose();
});
