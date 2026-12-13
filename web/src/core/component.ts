export type MountTarget = HTMLElement | DocumentFragment;
export type Size = number | string;
export type ChildrenCallback = () => void;

export interface FlexOptions {
  readonly space?: Size;
}

interface Binding {
  readonly target: 'self' | EventTarget;
  readonly type: string;
  readonly listener: EventListener;
  readonly options: AddEventListenerOptions | boolean | undefined;
  attached: boolean;
}

function cssSize(value: Size): string {
  return typeof value === 'number' ? `${value}px` : value;
}

let currentParent: Component | null = null;

export function registerChild(child: Component): void {
  currentParent?.addChild(child);
}

export function withChildren(
  parent: Component,
  callback: ChildrenCallback,
): void {
  const previous = currentParent;
  currentParent = parent;
  try {
    callback();
  } finally {
    currentParent = previous;
  }
}

export function withoutParent<T>(callback: () => T): T {
  const previous = currentParent;
  currentParent = null;
  try {
    return callback();
  } finally {
    currentParent = previous;
  }
}

/**
 * 最小 DOM 元件基类：链式修饰、子元件、挂载/卸载生命周期。
 * 样式由元件自己 registerStyle，不使用全局 styles.ts。
 */
export class Component {
  #element: HTMLElement | null;
  #parent: MountTarget | null = null;
  readonly #children: Component[] = [];
  readonly #bindings: Binding[] = [];
  #disposed = false;

  protected constructor(tag: string) {
    const element = document.createElement(tag);
    element.style.boxSizing = 'border-box';
    this.#element = element;
  }

  get element(): HTMLElement {
    return this.#requireElement();
  }

  get isMounted(): boolean {
    return this.#parent !== null;
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  mount(parent: MountTarget = document.body): this {
    this.#assertUsable();
    if (this.#parent === parent) {
      return this;
    }
    if (this.#parent !== null) {
      throw new Error('元件已挂载到另一个父节点。');
    }
    const element = this.#requireElement();
    parent.appendChild(element);
    this.#parent = parent;
    for (const binding of this.#bindings) {
      this.#attach(binding);
    }
    for (const child of this.#children) {
      if (!child.isMounted) {
        child.mount(element);
      }
    }
    this.onMount();
    return this;
  }

  unmount(): this {
    if (this.#parent === null) {
      return this;
    }
    this.onUnmount();
    for (const child of this.#children) {
      child.unmount();
    }
    for (const binding of this.#bindings) {
      this.#detach(binding);
    }
    this.#element?.remove();
    this.#parent = null;
    return this;
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.unmount();
    this.#disposed = true;
    this.onDispose();
    const children = [...this.#children];
    this.#children.length = 0;
    for (const child of children) {
      child.dispose();
    }
    this.#element = null;
  }

  addChild(child: Component): void {
    this.#assertUsable();
    if (child.#parent !== null || child.#disposed) {
      throw new Error('子元件已被挂载或释放。');
    }
    this.#children.push(child);
    if (this.isMounted) {
      child.mount(this.#requireElement());
    }
  }

  className(...names: string[]): this {
    const tokens = names.flatMap((name) => name.split(/\s+/)).filter(Boolean);
    this.#requireElement().classList.add(...tokens);
    return this;
  }

  toggleClass(name: string, force?: boolean): this {
    this.#requireElement().classList.toggle(name, force);
    return this;
  }

  attr(name: string, value: string | number | boolean): this {
    this.#requireElement().setAttribute(name, String(value));
    return this;
  }

  style(property: string, value: Size): this {
    this.#requireElement().style.setProperty(property, cssSize(value));
    return this;
  }

  on(
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions | boolean,
  ): this {
    this.#assertUsable();
    this.#bindings.push({
      target: 'self',
      type,
      listener,
      options,
      attached: false,
    });
    if (this.isMounted) {
      this.#attach(this.#bindings[this.#bindings.length - 1]!);
    }
    return this;
  }

  listen(
    target: EventTarget,
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions | boolean,
  ): this {
    this.#assertUsable();
    this.#bindings.push({
      target,
      type,
      listener,
      options,
      attached: false,
    });
    if (this.isMounted) {
      this.#attach(this.#bindings[this.#bindings.length - 1]!);
    }
    return this;
  }

  protected buildChildren(callback: ChildrenCallback): this {
    withChildren(this, callback);
    return this;
  }

  protected onMount(): void {}
  protected onUnmount(): void {}
  protected onDispose(): void {}

  #attach(binding: Binding): void {
    if (binding.attached) return;
    const target =
      binding.target === 'self'
        ? this.#requireElement()
        : binding.target;
    target.addEventListener(
      binding.type,
      binding.listener,
      binding.options,
    );
    binding.attached = true;
  }

  #detach(binding: Binding): void {
    if (!binding.attached) return;
    const target =
      binding.target === 'self'
        ? this.#requireElement()
        : binding.target;
    target.removeEventListener(
      binding.type,
      binding.listener,
      binding.options,
    );
    binding.attached = false;
  }

  #requireElement(): HTMLElement {
    if (this.#disposed || this.#element === null) {
      throw new Error('元件已释放，不能继续使用。');
    }
    return this.#element;
  }

  #assertUsable(): void {
    if (this.#disposed) {
      throw new Error('元件已释放，不能继续使用。');
    }
  }
}
