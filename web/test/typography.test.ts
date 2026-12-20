import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Text, TextArea } from '@/core/index.js';

test('Text 支持链式文本样式', () => {
  const text = Text('Hello')
    .fontSize(20)
    .fontWeight(600)
    .fontFamily('monospace')
    .lineHeight(1.5)
    .letterSpacing(2)
    .color('#ffffff')
    .textAlign('center')
    .textTransform('uppercase')
    .whiteSpace('nowrap')
    .wordBreak('break-word')
    .overflowWrap('anywhere')
    .textOverflow('ellipsis')
    .textDecoration('underline');

  assert.equal(text.element.style.fontSize, '20px');
  assert.equal(text.element.style.fontWeight, '600');
  assert.equal(text.element.style.fontFamily, 'monospace');
  assert.equal(text.element.style.lineHeight, '1.5');
  assert.equal(text.element.style.letterSpacing, '2px');
  assert.equal(text.element.style.color, '#ffffff');
  assert.equal(text.element.style.textAlign, 'center');
  assert.equal(text.element.style.textTransform, 'uppercase');
  assert.equal(text.element.style.whiteSpace, 'nowrap');
  assert.equal(text.element.style.wordBreak, 'break-word');
  assert.equal(text.element.style.overflowWrap, 'anywhere');
  assert.equal(text.element.style.textOverflow, 'ellipsis');
  assert.equal(text.element.style.textDecoration, 'underline');
  text.dispose();
});

test('TextArea 和 ellipsis 也支持文本样式', () => {
  const textarea = TextArea()
    .placeholder('Hi')
    .fontSize(14)
    .lineHeight('20px')
    .textAlign('left');
  assert.equal(textarea.element.style.fontSize, '14px');
  assert.equal(textarea.element.style.lineHeight, '20px');
  assert.equal(textarea.element.style.textAlign, 'left');
  textarea.dispose();

  const ellipsis = Text('Long').ellipsis();
  assert.equal(ellipsis.element.style.overflow, 'hidden');
  assert.equal(ellipsis.element.style.whiteSpace, 'nowrap');
  assert.equal(ellipsis.element.style.textOverflow, 'ellipsis');
  ellipsis.dispose();
});
