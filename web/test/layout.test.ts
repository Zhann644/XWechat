import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Column, Empty, Row } from '@/core/index.js';

test('布局链式方法可以设置尺寸、间距和居中', () => {
  const column = Column()
    .min_width(100)
    .width(240)
    .max_width(320)
    .padding(8)
    .gap(12)
    .center('horizontal');

  assert.equal(column.element.style.minWidth, '100px');
  assert.equal(column.element.style.width, '240px');
  assert.equal(column.element.style.maxWidth, '320px');
  assert.equal(column.element.style.padding, '');
  assert.equal(column.element.style.getPropertyValue('--xw-padding'), '8px');
  assert.equal(column.element.style.getPropertyValue('--xw-gap'), '12px');
  assert.equal(column.element.style.alignItems, 'center');
  assert.equal(column.element.style.justifyContent, '');

  const row = Row().center('horizontal');
  assert.equal(row.element.style.justifyContent, 'center');
  assert.equal(row.element.style.alignItems, '');

  const centered = Column().center('both');
  assert.equal(centered.element.style.alignItems, 'center');
  assert.equal(centered.element.style.justifyContent, 'center');

  const spacer = Empty().height(10);
  assert.equal(spacer.element.style.height, '10px');

  const flex = Column().flex(2);
  assert.equal(flex.element.style.flexGrow, '2');
  const flexShrink = Row().flex('0 1 auto');
  assert.equal(flexShrink.element.style.flexShrink, '1');
  const flexDefault = Column().flex();
  assert.equal(flexDefault.element.style.flexGrow, '1');
});
