import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEvent } from './dom.js';
import { Component } from '../src/component.js';

test('声明式描述生成 HTMLElement、属性和子节点', () => {
  const child = new Component({ tag: 'strong', children: 'world' });
  const component = new Component({
    tag: 'article',
    attributes: {
      id: 'card',
      'data-count': 2,
      hidden: false,
      'data-active': true,
    },
    props: { className: 'card' },
    children: ['hello ', child, 0],
  });

  const element = component.element;

  assert.ok(element instanceof HTMLElement);
  assert.equal(element.tagName, 'ARTICLE');
  assert.equal(element.id, 'card');
  assert.equal(element.getAttribute('data-count'), '2');
  assert.equal(element.hasAttribute('hidden'), false);
  assert.equal(element.getAttribute('data-active'), '');
  assert.equal(element.className, 'card');
  assert.equal(element.textContent, 'hello world0');
  assert.equal(component.createElement(), element);
});

test('mount/unmount 幂等、移除节点并复用根元素', () => {
  const parent = document.createElement('div');
  const component = new Component({ tag: 'div', children: 'content' });

  component.mount(parent);
  const element = component.element;
  assert.equal(parent.childNodes.length, 1);
  assert.equal(component.isMounted, true);
  assert.equal(component.parent, parent);

  component.mount(parent);
  assert.equal(parent.childNodes.length, 1);

  component.unmount();
  assert.equal(parent.childNodes.length, 0);
  assert.equal(component.isMounted, false);
  assert.equal(component.parent, null);

  component.unmount();
  component.mount(parent);
  assert.equal(parent.firstElementChild, element);
});

test('已挂载到其他父节点时拒绝重复挂载', () => {
  const first = document.createElement('div');
  const second = document.createElement('div');
  const component = new Component().mount(first);

  assert.throws(() => component.mount(second), /已挂载/);
  assert.equal(first.childNodes.length, 1);
  assert.equal(second.childNodes.length, 0);
  assert.equal(component.parent, first);
});

test('on() 返回 unsubscribe，unmount 自动解绑，重新 mount 只绑定一次', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const component = new Component({ tag: 'button' });
  const unsubscribe = component.on('click', () => {
    clicks += 1;
  });

  component.mount(parent);
  component.element.click();
  assert.equal(clicks, 1);

  component.mount(parent);
  component.element.click();
  assert.equal(clicks, 2);

  component.unmount();
  component.element.click();
  assert.equal(clicks, 2);

  component.mount(parent);
  component.element.click();
  assert.equal(clicks, 3);

  unsubscribe();
  component.element.click();
  assert.equal(clicks, 3);
});

test('listen() 管理外部 EventTarget 监听并在 unmount 时清理', () => {
  const parent = document.createElement('div');
  const target = document.createElement('div');
  let pings = 0;
  const component = new Component();
  component.listen(target, 'ping', () => {
    pings += 1;
  });

  component.mount(parent);
  target.dispatchEvent(createEvent('ping'));
  assert.equal(pings, 1);

  component.unmount();
  target.dispatchEvent(createEvent('ping'));
  assert.equal(pings, 1);

  component.mount(parent);
  target.dispatchEvent(createEvent('ping'));
  assert.equal(pings, 2);
});

test('声明式子元件随父元件挂载/卸载，监听不重复绑定', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const button = new Component({
    tag: 'button',
    children: 'click',
    events: {
      click: () => {
        clicks += 1;
      },
    },
  });
  const card = new Component({ tag: 'section', children: [button] });

  card.mount(parent);
  assert.equal(button.isMounted, true);
  button.element.click();
  assert.equal(clicks, 1);

  card.unmount();
  assert.equal(button.isMounted, false);
  button.element.click();
  assert.equal(clicks, 1);

  card.mount(parent);
  button.element.click();
  assert.equal(clicks, 2);

  card.mount(parent);
  button.element.click();
  assert.equal(clicks, 3);
});

test('dispose 永久清理监听并禁止再次使用', () => {
  const parent = document.createElement('div');
  let clicks = 0;
  const component = new Component({
    tag: 'button',
    events: {
      click: () => {
        clicks += 1;
      },
    },
  });
  const element = component.element;

  component.mount(parent);
  element.click();
  assert.equal(clicks, 1);

  component.dispose();
  assert.equal(parent.childNodes.length, 0);
  assert.equal(component.isDisposed, true);
  element.click();
  assert.equal(clicks, 1);
  assert.throws(() => component.mount(parent), /dispose/);
});
