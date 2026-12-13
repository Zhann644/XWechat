import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEvent } from './dom.js';
import {
  Button,
  Column,
  FontWeight,
  Row,
  Text,
  type ButtonComponent,
} from '../src/index.js';

test('Column/Row 回调按顺序添加子节点并设置 space', () => {
  const page = Column({ space: 20 }, () => {
    Text('title');
    Row({ space: 15 }, () => {
      Button('one');
      Button('two');
    });
    Text('footer');
  });

  const column = page.element;
  assert.equal(column.children.length, 3);
  assert.equal(column.style.display, 'flex');
  assert.equal(column.style.flexDirection, 'column');
  assert.equal(column.style.gap, '20px');
  assert.equal(column.children.item(0)?.textContent, 'title');
  assert.equal(column.children.item(2)?.textContent, 'footer');

  const row = column.children.item(1);
  assert.ok(row instanceof HTMLDivElement);
  assert.equal(row.style.display, 'flex');
  assert.equal(row.style.flexDirection, 'row');
  assert.equal(row.style.gap, '15px');
  assert.equal(row.children.length, 2);
  assert.equal(row.children.item(0)?.textContent, 'one');
  assert.equal(row.children.item(1)?.textContent, 'two');
});

test('Column/Row 支持省略 options 的 children 回调', () => {
  const page = Column(() => {
    Text('title');
    Row(() => {
      Button('one');
    });
  });

  assert.equal(page.element.children.length, 2);
  const row = page.element.children.item(1);
  assert.ok(row instanceof HTMLDivElement);
  assert.equal(row.children.length, 1);
});

test('链式修饰符返回 this 并写入 CSS', () => {
  const text = Text('hello');
  const returned = text
    .fontSize(24)
    .fontWeight(FontWeight.Bold)
    .padding(8)
    .margin('4px')
    .width('50%')
    .height(40)
    .borderRadius(6)
    .space(2);

  assert.equal(returned, text);
  assert.equal(text.element.style.fontSize, '24px');
  assert.equal(text.element.style.fontWeight, 'bold');
  assert.equal(text.element.style.padding, '8px');
  assert.equal(text.element.style.margin, '4px');
  assert.equal(text.element.style.width, '50%');
  assert.equal(text.element.style.height, '40px');
  assert.equal(text.element.style.borderRadius, '6px');
  assert.equal(text.element.style.gap, '2px');

  assert.equal(text.text('world'), text);
  assert.equal(text.element.textContent, 'world');
});

test('className/attr/style/toggleClass 直接写在元件上', () => {
  const text = Text('hello');

  const returned = text
    .className('a b')
    .className('c')
    .toggleClass('is-active')
    .attr('role', 'note')
    .style('display', 'block')
    .style('width', 120);

  assert.equal(returned, text);
  assert.ok(text.element.classList.contains('a'));
  assert.ok(text.element.classList.contains('b'));
  assert.ok(text.element.classList.contains('c'));
  assert.ok(text.element.classList.contains('is-active'));
  assert.equal(text.element.getAttribute('role'), 'note');
  assert.equal(text.element.style.display, 'block');
  assert.equal(text.element.style.width, '120px');

  text.toggleClass('is-active', false);
  assert.equal(text.element.classList.contains('is-active'), false);
  text.toggleClass('is-active', true);
  assert.ok(text.element.classList.contains('is-active'));
});

test('mount/unmount 幂等且事件不重复绑定', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const page = Column({ space: 10 }, () => {
    Button('click').onClick(() => {
      clicks += 1;
    });
  });
  const button = page.element.querySelector('button');
  assert.ok(button);

  page.mount(parent);
  page.mount(parent);
  assert.equal(parent.children.length, 1);
  button.click();
  assert.equal(clicks, 1);

  page.unmount();
  button.click();
  assert.equal(clicks, 1);

  page.mount(parent);
  page.mount(parent);
  button.click();
  assert.equal(clicks, 2);
});

test('声明式子元件跟随父元件挂载/卸载', () => {
  const parent = document.createElement('div');
  let child!: ButtonComponent;
  const page = Column(() => {
    child = Button('child');
  });

  page.mount(parent);
  assert.equal(child.isMounted, true);

  page.unmount();
  assert.equal(child.isMounted, false);

  page.mount(parent);
  assert.equal(child.isMounted, true);
});

test('on()/listen() 也遵循挂载/卸载生命周期', () => {
  const parent = document.createElement('div');
  const external = document.createElement('div');
  let ownClicks = 0;
  let pings = 0;
  const text = Text('x')
    .on('click', () => {
      ownClicks += 1;
    })
    .listen(external, 'ping', () => {
      pings += 1;
    });

  text.mount(parent);
  text.element.click();
  external.dispatchEvent(createEvent('ping'));
  assert.equal(ownClicks, 1);
  assert.equal(pings, 1);

  text.unmount();
  text.element.click();
  external.dispatchEvent(createEvent('ping'));
  assert.equal(ownClicks, 1);
  assert.equal(pings, 1);

  text.mount(parent);
  text.element.click();
  external.dispatchEvent(createEvent('ping'));
  assert.equal(ownClicks, 2);
  assert.equal(pings, 2);
});

test('dispose 清理监听并禁止再次使用', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const button = Button('x').onClick(() => {
    clicks += 1;
  });
  const element = button.element;

  button.mount(parent);
  element.click();
  assert.equal(clicks, 1);

  button.dispose();
  assert.equal(parent.children.length, 0);
  assert.equal(button.isDisposed, true);
  element.click();
  assert.equal(clicks, 1);
  assert.throws(() => button.mount(parent), /dispose/);
});
