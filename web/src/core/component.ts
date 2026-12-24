export type MountTarget = HTMLElement | DocumentFragment;
export type Size = number | string;

interface Binding {
  readonly target: 'self' | EventTarget;
  readonly type: string;
  readonly listener: EventListener;
  attached: boolean;
}

function cssSize(value: Size): string {
  return typeof value === 'number' ? `${value}px` : value;
}

/**
 * 最小 DOM 元件基类：链式修饰、子元件、挂载/卸载生命周期。
 * 挂载/卸载是幂等的；生命周期误用不会抛异常。
 */
export class Component {
  readonly #element: HTMLElement;
  #parent: MountTarget | undefined;
  readonly #children: Component[] = [];
  readonly #bindings: Binding[] = [];
  #disposed = false;

  protected constructor(tag: string) {
    const element = document.createElement(tag);
    element.style.boxSizing = 'border-box';
    this.#element = element;
  }

  get element(): HTMLElement {
    return this.#element;
  }

  get isMounted(): boolean {
    return this.#parent !== undefined;
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  mount(parent: MountTarget = document.body): this {
    if (this.#disposed || this.#parent === parent) return this;
    if (this.#parent !== undefined) return this;

    parent.appendChild(this.#element);
    this.#parent = parent;
    for (const binding of this.#bindings) this.#attach(binding);
    for (const child of this.#children) {
      if (child.isMounted) continue;
      child.mount(this.#element);
      if (child.isMounted) this.onChildMount(child);
    }

    this.onMount();
    return this;
  }

  unmount(): this {
    if (this.#parent === undefined) return this;

    this.onUnmount();
    for (const child of this.#children) {
      if (!child.isMounted) continue;
      child.unmount();
      this.onChildUnmount(child);
    }
    for (const binding of this.#bindings) this.#detach(binding);
    this.#element.remove();
    this.#parent = undefined;
    return this;
  }

  dispose(): void {
    if (this.#disposed) return;

    this.unmount();
    this.#disposed = true;
    this.onDispose();
    this.#bindings.length = 0;
    const children = [...this.#children];
    this.#children.length = 0;
    for (const child of children) child.dispose();
  }

  addChild(child: Component): this {
    if (this.#disposed || child.#disposed || child.#parent !== undefined)
      return this;
    this.#children.push(child);
    if (this.isMounted) {
      child.mount(this.#element);
      if (child.isMounted) this.onChildMount(child);
    }
    return this;
  }

  removeChild(child: Component): this {
    const index = this.#children.indexOf(child);
    if (index === -1) return this;
    this.#children.splice(index, 1);
    if (child.isMounted) {
      child.unmount();
      this.onChildUnmount(child);
    }
    return this;
  }

  addChildren(children: Component[]): this {
    for (const child of children) this.addChild(child);
    return this;
  }

  className(...names: string[]): this {
    const tokens = names.flatMap((name) => name.split(/\s+/)).filter(Boolean);
    this.#element.classList.add(...tokens);
    return this;
  }

  toggleClass(name: string, force?: boolean): this {
    this.#element.classList.toggle(name, force);
    return this;
  }

  attr(name: string, value: string | number | boolean): this {
    this.#element.setAttribute(name, String(value));
    return this;
  }

  style(property: string, value: Size): this {
    this.#element.style.setProperty(property, cssSize(value));
    return this;
  }

  width(size: Size): this {
    return this.style('width', size);
  }

  height(size: Size): this {
    return this.style('height', size);
  }

  min_width(size: Size): this {
    return this.style('min-width', size);
  }

  min_height(size: Size): this {
    return this.style('min-height', size);
  }

  max_width(size: Size): this {
    return this.style('max-width', size);
  }

  max_height(size: Size): this {
    return this.style('max-height', size);
  }

  margin(size: Size): this {
    return this.style('margin', size);
  }

  grow(factor = 1): this {
    return this.style('flex-grow', String(factor));
  }

  shrink(factor = 1): this {
    return this.style('flex-shrink', String(factor));
  }

  basis(size: Size): this {
    return this.style('flex-basis', size);
  }

  padding(value: Size): this {
    return this.style('padding', value);
  }

  display(value: string): this {
    return this.style('display', value);
  }

  alignItems(value: string): this {
    return this.style('align-items', value);
  }

  justifyContent(value: string): this {
    return this.style('justify-content', value);
  }

  flexDirection(value: string): this {
    return this.style('flex-direction', value);
  }

  alignSelf(value: string): this {
    return this.style('align-self', value);
  }

  background(value: string): this {
    return this.style('background', value);
  }

  border(value: string): this {
    return this.style('border', value);
  }

  borderTop(value: string): this {
    return this.style('border-top', value);
  }

  borderRight(value: string): this {
    return this.style('border-right', value);
  }

  borderBottom(value: string): this {
    return this.style('border-bottom', value);
  }

  borderLeft(value: string): this {
    return this.style('border-left', value);
  }

  borderRadius(value: Size): this {
    return this.style('border-radius', value);
  }

  overflow(value: string): this {
    return this.style('overflow', value);
  }

  overflowX(value: string): this {
    return this.style('overflow-x', value);
  }

  overflowY(value: string): this {
    return this.style('overflow-y', value);
  }

  cursor(value: string): this {
    return this.style('cursor', value);
  }

  position(value: string): this {
    return this.style('position', value);
  }

  top(value: Size): this {
    return this.style('top', value);
  }

  right(value: Size): this {
    return this.style('right', value);
  }

  bottom(value: Size): this {
    return this.style('bottom', value);
  }

  left(value: Size): this {
    return this.style('left', value);
  }

  on(type: string, listener: EventListener): this {
    if (this.#disposed) return this;
    const binding: Binding = {
      target: 'self',
      type,
      listener,
      attached: false,
    };
    this.#bindings.push(binding);
    if (this.isMounted) this.#attach(binding);
    return this;
  }

  listen(target: EventTarget, type: string, listener: EventListener): this {
    if (this.#disposed) return this;
    const binding: Binding = {
      target,
      type,
      listener,
      attached: false,
    };
    this.#bindings.push(binding);
    if (this.isMounted) this.#attach(binding);
    return this;
  }

  off(type: string, listener?: EventListener): this {
    if (this.#disposed) return this;
    this.#removeBindings(
      (binding) =>
        binding.target === 'self' &&
        binding.type === type &&
        (listener === undefined || binding.listener === listener),
    );
    return this;
  }

  unlisten(
    target: EventTarget,
    type: string,
    listener?: EventListener,
  ): this {
    if (this.#disposed) return this;
    this.#removeBindings(
      (binding) =>
        binding.target !== 'self' &&
        binding.target === target &&
        binding.type === type &&
        (listener === undefined || binding.listener === listener),
    );
    return this;
  }

  protected onMount(): void {}
  protected onUnmount(): void {}
  protected onDispose(): void {}
  protected onChildMount(_child: Component): void {}
  protected onChildUnmount(_child: Component): void {}
  protected onListenerAttach(
    _target: EventTarget | 'self',
    _type: string,
    _listener: EventListener,
  ): void {}
  protected onListenerDetach(
    _target: EventTarget | 'self',
    _type: string,
    _listener: EventListener,
  ): void {}

  #attach(binding: Binding): void {
    if (binding.attached) return;
    const target =
      binding.target === 'self' ? this.#element : binding.target;
    target.addEventListener(binding.type, binding.listener);
    binding.attached = true;
    this.onListenerAttach(binding.target, binding.type, binding.listener);
  }

  #detach(binding: Binding): void {
    if (!binding.attached) return;
    const target =
      binding.target === 'self' ? this.#element : binding.target;
    target.removeEventListener(binding.type, binding.listener);
    binding.attached = false;
    this.onListenerDetach(binding.target, binding.type, binding.listener);
  }

  #removeBindings(match: (binding: Binding) => boolean): void {
    const kept: Binding[] = [];
    for (const binding of this.#bindings)
      if (match(binding)) this.#detach(binding);
      else kept.push(binding);
    this.#bindings.length = 0;
    this.#bindings.push(...kept);
  }
}
