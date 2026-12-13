/** 元件可以挂载到的节点：普通元素或 DocumentFragment。 */
export type MountTarget = HTMLElement | DocumentFragment;

/** 尺寸：数字按 px 处理，字符串原样写入 CSS。 */
export type Size = number | string;

/** 声明式子节点的构建回调。 */
export type ChildrenCallback = () => void;

/** 常用字重。 */
export enum FontWeight {
  Lighter = 'lighter',
  Normal = 'normal',
  Regular = 'normal',
  Medium = '500',
  SemiBold = '600',
  Bold = 'bold',
  Bolder = 'bolder',
}

/** Column/Row 的通用选项。 */
export interface FlexOptions {
  /** 子节点间距，数字按 px。 */
  space?: Size;
}

interface ListenerBinding {
  target: 'self' | EventTarget;
  type: string;
  listener: EventListener;
  options: AddEventListenerOptions | boolean | undefined;
  attached: boolean;
  handler: EventListener | null;
}

function toCssSize(value: Size): string {
  return typeof value === 'number' ? `${value}px` : value;
}

let currentParent: Component | null = null;

/** @internal 把工厂创建的元件登记到当前 builder 父级。 */
export function registerChild(child: Component): void {
  currentParent?.addChild(child);
}

/** @internal 在 parent 的上下文里同步执行子节点回调。 */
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

/**
 * @internal 在没有任何父元件上下文的隔离环境里创建元件。
 * 用于动态列表：条目会自己 mount 到列表容器，不应该被登记到外层 builder。
 */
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
 * 内部元件基类：负责 DOM、链式修饰符、子节点和监听器生命周期。
 * 使用 Column/Row/Text/Button/Input 工厂构建，而不是直接 new。
 */
export class Component {
  #element: HTMLElement | null;
  #parent: MountTarget | null = null;
  #children: Component[] = [];
  #bindings: ListenerBinding[] = [];
  #disposed = false;

  protected constructor(tag: string) {
    const element = document.createElement(tag);
    element.style.boxSizing = 'border-box';
    this.#element = element;
  }

  /** 返回根元素；dispose 后会抛错。 */
  createElement(): HTMLElement {
    return this.#requireElement();
  }

  /** 根元素快捷方式。 */
  get element(): HTMLElement {
    return this.createElement();
  }

  /** 当前是否已挂载。 */
  get isMounted(): boolean {
    return this.#parent !== null;
  }

  /** 是否已经 dispose；dispose 后元件不可再使用。 */
  get isDisposed(): boolean {
    return this.#disposed;
  }

  /** 当前挂载到的父节点；未挂载时为 null。 */
  get parent(): MountTarget | null {
    return this.#parent;
  }

  /** 链式注册根元素事件；挂载时绑定，卸载时解绑。 */
  on<K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): this {
    this.listenTo('self', type, listener as EventListener, options);
    return this;
  }

  /** 链式注册任意 EventTarget 事件；生命周期与 on() 相同。 */
  listen(
    target: EventTarget,
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions | boolean,
  ): this {
    this.listenTo(target, type, listener, options);
    return this;
  }

  padding(value: Size): this {
    return this.#setStyle('padding', toCssSize(value));
  }

  margin(value: Size): this {
    return this.#setStyle('margin', toCssSize(value));
  }

  width(value: Size): this {
    return this.#setStyle('width', toCssSize(value));
  }

  height(value: Size): this {
    return this.#setStyle('height', toCssSize(value));
  }

  fontSize(value: Size): this {
    return this.#setStyle('font-size', toCssSize(value));
  }

  fontWeight(value: FontWeight | number | string): this {
    return this.#setStyle('font-weight', String(value));
  }

  color(value: string): this {
    return this.#setStyle('color', value);
  }

  /** ArkUI 风格的字体颜色别名。 */
  fontColor(value: string): this {
    return this.color(value);
  }

  backgroundColor(value: string): this {
    return this.#setStyle('background-color', value);
  }

  borderRadius(value: Size): this {
    return this.#setStyle('border-radius', toCssSize(value));
  }

  /** 设置 flex/grid 间距；Column/Row 构造后也可继续调整。 */
  space(value: Size): this {
    return this.#setStyle('gap', toCssSize(value));
  }

  /** 添加一个或多个 CSS class；支持空格分隔，重复调用会累加。 */
  className(...names: string[]): this {
    const element = this.#requireElement();
    for (const name of names) {
      for (const token of name.split(/\s+/)) {
        if (token !== '') {
          element.classList.add(token);
        }
      }
    }
    return this;
  }

  /** 切换一个 CSS class；传入 force 可明确添加或移除。 */
  toggleClass(name: string, force?: boolean): this {
    const classList = this.#requireElement().classList;
    if (force === undefined) {
      classList.toggle(name);
    } else {
      classList.toggle(name, force);
    }
    return this;
  }

  /** 设置任意 HTML 属性；值会转成字符串。 */
  attr(name: string, value: string | number | boolean): this {
    this.#requireElement().setAttribute(name, String(value));
    return this;
  }

  /** 设置任意 CSS 属性；数字按 px 处理，字符串原样写入。 */
  style(property: string, value: Size): this {
    return this.#setStyle(property, toCssSize(value));
  }

  /**
   * 把根元素挂到 parent（默认为 document.body）。
   *
   * - 未挂载：append 根元素、绑定监听并激活声明式子元件。
   * - 已挂载到同一个 parent：幂等 no-op，不会重复绑定或插入。
   * - 已挂载到其他 parent：抛错，必须先 unmount()。
   */
  mount(parent: MountTarget = document.body): this {
    this.#assertUsable();
    if (this.#parent === parent) {
      return this;
    }
    if (this.#parent !== null) {
      throw new Error(
        'Component 已挂载到其他父节点；请先调用 unmount() 再重新挂载。',
      );
    }

    const element = this.#requireElement();
    parent.appendChild(element);
    try {
      this.#activate(parent);
    } catch (error) {
      this.#deactivate();
      element.remove();
      throw error;
    }
    return this;
  }

  /** 解绑监听、停用子元件并移除根元素；幂等，可再次 mount()。 */
  unmount(): this {
    if (this.#parent === null) {
      return this;
    }
    const element = this.#element;
    this.#deactivate();
    element?.remove();
    return this;
  }

  /** 永久清理监听、子元件和根元素；dispose 后不可再使用。 */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#deactivate();
    this.onDispose();
    this.#element?.remove();

    const children = this.#children;
    this.#children = [];
    for (const child of children) {
      child.dispose();
    }

    this.#bindings.length = 0;
    this.#element = null;
  }

  /** @internal 仅由 builder 工厂/registerChild 调用。 */
  addChild(child: Component): void {
    this.#assertUsable();
    if (child.#parent !== null) {
      throw new Error('子元件已挂载，不能同时加入另一个父元件。');
    }
    this.#children.push(child);
    this.#requireElement().appendChild(child.createElement());
  }

  /** @internal 子类用它注册事件并拿到取消函数。 */
  protected listenTo(
    target: 'self' | EventTarget,
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions | boolean,
  ): () => void {
    this.#assertUsable();
    const binding: ListenerBinding = {
      target,
      type,
      listener,
      options,
      attached: false,
      handler: null,
    };
    this.#bindings.push(binding);
    if (this.#parent !== null) {
      this.#attach(binding);
    }
    return () => {
      this.#detach(binding);
      const index = this.#bindings.indexOf(binding);
      if (index !== -1) {
        this.#bindings.splice(index, 1);
      }
    };
  }

  /** @internal 子类构造时声明自己的子元件。 */
  protected buildChildren(callback: ChildrenCallback): this {
    withChildren(this, callback);
    return this;
  }

  /** @internal 子类可覆盖：元件挂载完成时调用。 */
  protected onMount(): void {}

  /** @internal 子类可覆盖：元件卸载时调用。 */
  protected onUnmount(): void {}

  /** @internal 子类可覆盖：元件 dispose 时调用。 */
  protected onDispose(): void {}

  #setStyle(property: string, value: string): this {
    this.#requireElement().style.setProperty(property, value);
    return this;
  }

  #activate(parent: MountTarget): void {
    this.#parent = parent;
    for (const binding of this.#bindings) {
      this.#attach(binding);
    }
    this.onMount();
    for (const child of this.#children) {
      if (child.isDisposed) {
        continue;
      }
      if (child.#parent !== null) {
        throw new Error('子元件已被单独挂载，无法再次激活。');
      }
      child.#activate(this.#requireElement());
    }
  }

  #deactivate(): void {
    this.onUnmount();
    for (const binding of this.#bindings) {
      this.#detach(binding);
    }
    for (const child of this.#children) {
      if (this.#element !== null && child.#parent === this.#element) {
        child.#deactivate();
      }
    }
    this.#parent = null;
  }

  #attach(binding: ListenerBinding): void {
    if (binding.attached || this.#disposed) {
      return;
    }
    const target =
      binding.target === 'self' ? this.#requireElement() : binding.target;
    const once =
      typeof binding.options === 'object' &&
      binding.options !== null &&
      binding.options.once === true;
    const handler: EventListener = (event) => {
      if (once) {
        binding.attached = false;
        binding.handler = null;
      }
      binding.listener(event);
    };
    target.addEventListener(binding.type, handler, binding.options);
    binding.attached = true;
    binding.handler = handler;
  }

  #detach(binding: ListenerBinding): void {
    if (!binding.attached) {
      return;
    }
    const target = binding.target === 'self' ? this.#element : binding.target;
    if (target !== null && binding.handler !== null) {
      target.removeEventListener(
        binding.type,
        binding.handler,
        binding.options,
      );
    }
    binding.attached = false;
    binding.handler = null;
  }

  #requireElement(): HTMLElement {
    this.#assertUsable();
    if (this.#element === null) {
      throw new Error('Component 根元素已释放。');
    }
    return this.#element;
  }

  #assertUsable(): void {
    if (this.#disposed) {
      throw new Error('Component 已 dispose，不能继续使用。');
    }
  }
}
