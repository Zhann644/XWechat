import assert from 'node:assert/strict';
import test from 'node:test';
import './dom.js';
import { Component } from '@/core/index.js';
import { click } from './helpers.js';

class TestComponent extends Component {
  readonly events: string[] = [];

  constructor(name: string) {
    super('div');
    this.attr('data-name', name);
  }

  protected override onMount(): void {
    this.events.push('mount');
  }

  protected override onUnmount(): void {
    this.events.push('unmount');
  }

  protected override onDispose(): void {
    this.events.push('dispose');
  }

  protected override onChildMount(child: Component): void {
    this.events.push(
      `child-mount:${child.element.dataset['name'] ?? ''}`,
    );
  }

  protected override onChildUnmount(child: Component): void {
    this.events.push(
      `child-unmount:${child.element.dataset['name'] ?? ''}`,
    );
  }

  protected override onListenerAttach(
    _target: EventTarget | 'self',
    type: string,
  ): void {
    this.events.push(`attach:${type}`);
  }

  protected override onListenerDetach(
    _target: EventTarget | 'self',
    type: string,
  ): void {
    this.events.push(`detach:${type}`);
  }
}

test('Component 管理 child 的挂载、卸载和移除', () => {
  const parent = new TestComponent('parent');
  const child = new TestComponent('child');
  parent.addChild(child);
  assert.equal(child.isMounted, false);

  parent.mount(document.body);
  assert.equal(child.isMounted, true);
  assert.deepEqual(parent.events, ['child-mount:child', 'mount']);

  parent.removeChild(child);
  assert.equal(child.isMounted, false);
  assert.equal(parent.element.contains(child.element), false);
  assert.deepEqual(parent.events, [
    'child-mount:child',
    'mount',
    'child-unmount:child',
  ]);

  parent.addChild(child);
  assert.equal(child.isMounted, true);
  assert.ok(parent.events.includes('child-mount:child'));

  parent.dispose();
  assert.equal(parent.isDisposed, true);
  assert.equal(child.isDisposed, true);
});

test('Component 管理事件监听器的注册、移除和生命周期', () => {
  const component = new TestComponent('listeners');
  const parent = document.createElement('div');
  document.body.append(parent);

  let clicks = 0;
  const onClick = () => {
    clicks += 1;
  };
  component.on('click', onClick);
  assert.equal(component.events.length, 0);

  component.mount(parent);
  assert.ok(component.events.includes('attach:click'));
  click(component.element);
  assert.equal(clicks, 1);

  component.off('click', onClick);
  assert.ok(component.events.includes('detach:click'));
  click(component.element);
  assert.equal(clicks, 1);

  component.on('click', onClick);
  assert.ok(component.events.includes('attach:click'));

  let keys = 0;
  const onKeydown = () => {
    keys += 1;
  };
  component.listen(document, 'keydown', onKeydown);
  assert.ok(component.events.includes('attach:keydown'));
  document.dispatchEvent(new window.Event('keydown'));
  assert.equal(keys, 1);

  component.unlisten(document, 'keydown', onKeydown);
  assert.ok(component.events.includes('detach:keydown'));
  document.dispatchEvent(new window.Event('keydown'));
  assert.equal(keys, 1);

  component.dispose();
  assert.equal(component.isDisposed, true);
  parent.remove();
});
