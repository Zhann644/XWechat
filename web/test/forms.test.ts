import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Input, TextArea } from '@/core/index.js';

test('Input 只通过方法设置配置', () => {
  const input = Input()
    .placeholder('you@example.com')
    .type('email');
  input.value = 'hello@example.com';

  assert.equal(input.inputElement.placeholder, 'you@example.com');
  assert.equal(input.inputElement.type, 'email');
  assert.equal(input.value, 'hello@example.com');
  input.dispose();
});

test('TextArea 通过方法设置 placeholder、rows 和 value', () => {
  const textarea = TextArea()
    .placeholder('写点什么')
    .rows(4);
  textarea.value = 'hello';

  assert.equal(textarea.textAreaElement.placeholder, '写点什么');
  assert.equal(String(textarea.textAreaElement.rows), '4');
  assert.equal(textarea.value, 'hello');
  textarea.dispose();
});
