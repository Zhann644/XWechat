import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Window } from 'happy-dom';

import { Component } from '../src/component.js';
import { HelloComponent } from '../src/components/hello.js';

// happy-dom 只用于测试环境；浏览器运行时直接使用原生 DOM。
const browserWindow = new Window();
Object.assign(globalThis, {
  window: browserWindow,
  document: browserWindow.document,
  HTMLElement: browserWindow.HTMLElement,
});

class TestComponent extends Component {
  renderCount = 0;

  protected override render(): HTMLElement {
    this.renderCount += 1;
    const element = document.createElement('div');
    element.textContent = 'test-component';
    return element;
  }
}

test('createElement 生成并缓存 HTMLElement', () => {
  const component = new TestComponent();

  const element = component.createElement();

  assert.ok(element instanceof HTMLElement);
  assert.equal(element.textContent, 'test-component');
  assert.equal(component.createElement(), element);
  assert.equal(component.renderCount, 1);
  assert.equal(element.parentNode, null);
  assert.equal(component.isMounted, false);
  assert.equal(component.parent, null);
});

test('mount 把元件挂到指定父节点且不会重复插入', () => {
  const parent = document.createElement('div');
  const component = new TestComponent();

  component.mount(parent);

  assert.equal(parent.childNodes.length, 1);
  assert.equal(parent.firstElementChild, component.element);
  assert.equal(component.isMounted, true);
  assert.equal(component.parent, parent);

  component.mount(parent);

  assert.equal(parent.childNodes.length, 1);
});

test('unmount 移除节点、可重复调用并支持重新挂载', () => {
  const parent = document.createElement('div');
  const component = new TestComponent().mount(parent);
  const element = component.element;

  component.unmount();

  assert.equal(parent.childNodes.length, 0);
  assert.equal(component.isMounted, false);
  assert.equal(component.parent, null);

  component.unmount();
  assert.equal(parent.childNodes.length, 0);

  component.mount(parent);

  assert.equal(parent.firstElementChild, element);
  assert.equal(component.renderCount, 1);
});

test('已挂载到其他父节点时拒绝重复挂载', () => {
  const first = document.createElement('div');
  const second = document.createElement('div');
  const component = new TestComponent().mount(first);

  assert.throws(() => component.mount(second), /已挂载/);

  assert.equal(first.childNodes.length, 1);
  assert.equal(second.childNodes.length, 0);
  assert.equal(component.parent, first);
});

test('mount 默认挂到 document.body', () => {
  const component = new TestComponent();

  component.mount();

  assert.equal(component.parent, document.body);
  assert.ok(document.body.contains(component.element));

  component.unmount();
  assert.equal(document.body.childNodes.length, 0);
});

test('HelloComponent 能生成、挂载并响应点击', () => {
  const parent = document.createElement('div');
  const component = new HelloComponent().mount(parent);

  assert.ok(component.element instanceof HTMLElement);
  assert.equal(component.element.getAttribute('data-component'), 'hello');

  const button = component.element.querySelector('button');
  assert.ok(button);

  button.click();

  assert.match(component.element.textContent ?? '', /已点击 1 次/);
});
