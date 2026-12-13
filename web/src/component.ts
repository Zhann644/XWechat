/** 元件可以挂载到的节点：普通元素或 DocumentFragment。 */
export type MountTarget = HTMLElement | DocumentFragment;

/** HTML 属性值；false、null、undefined 会跳过，true 写成无值属性。 */
export type AttributeValue = string | number | boolean | null | undefined;

/** 子节点：元件、原生节点、文本或空值。 */
export type ComponentChild =
  Component | Node | string | number | null | undefined | false;

/** 根元素事件处理函数。 */
export type EventHandler = (event: Event) => void;

/** 声明式元素描述。 */
export interface ComponentOptions {
  /** 标签名，默认 div。 */
  tag?: string;
  /** HTML 属性；布尔 false 表示移除，true 表示无值属性。 */
  attributes?: Record<string, AttributeValue>;
  /** 直接写到元素对象上的 property，例如 value、checked、className。 */
  props?: Record<string, unknown>;
  /** 子节点，按声明顺序 append。 */
  children?: ComponentChild | readonly ComponentChild[];
  /** 根元素事件，key 为事件名。 */
  events?: Record<string, EventHandler>;
}

interface ListenerBinding {
  target: 'self' | EventTarget;
  type: string;
  listener: EventListener;
  options: AddEventListenerOptions | boolean | undefined;
  attached: boolean;
  handler: EventListener | null;
}

function applyAttributes(
  element: HTMLElement,
  attributes: Record<string, AttributeValue> | undefined,
): void {
  if (attributes === undefined) {
    return;
  }
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) {
      continue;
    }
    element.setAttribute(name, value === true ? '' : String(value));
  }
}

function applyProps(
  element: HTMLElement,
  props: Record<string, unknown> | undefined,
): void {
  if (props !== undefined) {
    Object.assign(element, props);
  }
}

function isComponentChildArray(
  value: ComponentChild | readonly ComponentChild[],
): value is readonly ComponentChild[] {
  return Array.isArray(value);
}

/**
 * 声明式 DOM 元件。
 *
 * 通过 ComponentOptions 描述标签、属性、props、子节点和事件；
 * 同一个实例始终复用同一个根元素，mount()/unmount() 不会重建 DOM。
 * 事件监听由基类统一管理：mount() 绑定，unmount() 解绑，dispose() 永久清理。
 */
export class Component {
  #options: ComponentOptions;
  #element: HTMLElement | null = null;
  #parent: MountTarget | null = null;
  #children: Component[] = [];
  #bindings: ListenerBinding[] = [];
  #disposed = false;

  constructor(options: ComponentOptions = {}) {
    this.#options = options;
    for (const [type, listener] of Object.entries(options.events ?? {})) {
      this.#register('self', type, listener, undefined);
    }
  }

  /** 返回根元素；首次调用时按声明描述构建，之后复用缓存。 */
  createElement(): HTMLElement {
    this.#assertUsable();
    let element = this.#element;
    if (element === null) {
      element = this.#build();
      this.#element = element;
    }
    return element;
  }

  /** 根元素的只读快捷方式，等价于 createElement()。 */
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

  /**
   * 为根元素注册事件，返回取消函数。
   * 监听会在 mount() 时绑定，unmount() 时解绑。
   */
  on<K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): () => void {
    return this.#register('self', type, listener as EventListener, options);
  }

  /**
   * 为任意 EventTarget（例如 window、document 或另一个元素）注册事件，
   * 返回取消函数；生命周期与 on() 相同。
   */
  listen(
    target: EventTarget,
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions | boolean,
  ): () => void {
    return this.#register(target, type, listener, options);
  }

  /**
   * 把根元素挂到 parent（默认为 document.body）。
   *
   * - 未挂载：构建根元素、append、绑定监听并激活声明式子元件。
   * - 已挂载到同一个 parent：幂等 no-op，不会重复绑定监听或插入节点。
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

    const element = this.createElement();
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

  /**
   * 从当前父节点移除根元素、解绑监听并停用声明式子元件。
   *
   * 未挂载时幂等 no-op；根元素和实例状态保留，可再次 mount()。
   */
  unmount(): this {
    if (this.#parent === null) {
      return this;
    }
    const element = this.#element;
    this.#deactivate();
    element?.remove();
    return this;
  }

  /**
   * 永久清理：解绑监听、递归 dispose 子元件、移除并释放根元素。
   * dispose 后再次 mount()/createElement()/on() 会抛错。
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#deactivate();
    this.#element?.remove();

    const children = this.#children;
    this.#children = [];
    for (const child of children) {
      child.dispose();
    }

    this.#bindings.length = 0;
    this.#element = null;
  }

  #build(): HTMLElement {
    const { tag = 'div', attributes, props, children } = this.#options;
    const element = document.createElement(tag);
    applyAttributes(element, attributes);
    applyProps(element, props);

    if (children !== undefined && children !== null && children !== false) {
      if (isComponentChildArray(children)) {
        for (const child of children) {
          this.#appendChild(element, child);
        }
      } else {
        this.#appendChild(element, children);
      }
    }
    return element;
  }

  #appendChild(parent: HTMLElement, child: ComponentChild): void {
    if (child === null || child === undefined || child === false) {
      return;
    }
    if (child instanceof Component) {
      if (child.#parent !== null) {
        throw new Error('子元件已挂载，不能同时作为声明式子节点。');
      }
      this.#children.push(child);
      parent.appendChild(child.element);
      return;
    }
    if (typeof child === 'string' || typeof child === 'number') {
      parent.appendChild(document.createTextNode(String(child)));
      return;
    }
    parent.appendChild(child);
  }

  #activate(parent: MountTarget): void {
    this.#parent = parent;
    for (const binding of this.#bindings) {
      this.#attach(binding);
    }
    for (const child of this.#children) {
      if (child.isDisposed) {
        continue;
      }
      if (child.#parent !== null) {
        throw new Error('声明式子元件已被单独挂载，无法重复挂载。');
      }
      child.#activate(this.element);
    }
  }

  #deactivate(): void {
    for (const binding of this.#bindings) {
      this.#detach(binding);
    }
    for (const child of this.#children) {
      if (child.#parent === this.#element) {
        child.#deactivate();
      }
    }
    this.#parent = null;
  }

  #register(
    target: 'self' | EventTarget,
    type: string,
    listener: EventListener,
    options: AddEventListenerOptions | boolean | undefined,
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

  #attach(binding: ListenerBinding): void {
    if (binding.attached || this.#disposed) {
      return;
    }
    const target =
      binding.target === 'self' ? this.createElement() : binding.target;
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

  #assertUsable(): void {
    if (this.#disposed) {
      throw new Error('Component 已 dispose，不能继续使用。');
    }
  }
}
