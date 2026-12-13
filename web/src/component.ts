/** 元件可以挂载到的节点：普通元素或 DocumentFragment。 */
export type MountTarget = HTMLElement | DocumentFragment;

/**
 * DOM 元件基类。
 *
 * 子类实现 render() 构建根元素；基类负责缓存、挂载与卸载。
 * 同一个实例始终复用同一个根元素，mount()/unmount() 不会重建 DOM。
 */
export abstract class Component {
  #element: HTMLElement | null = null;
  #parent: MountTarget | null = null;

  /** 构建并返回元件的根元素。子类只应在这里创建自己的 DOM。 */
  protected abstract render(): HTMLElement;

  /** 返回根元素；首次调用时执行 render()，之后复用缓存。 */
  createElement(): HTMLElement {
    let element = this.#element;
    if (element === null) {
      element = this.render();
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

  /** 当前挂载到的父节点；未挂载时为 null。 */
  get parent(): MountTarget | null {
    return this.#parent;
  }

  /**
   * 把根元素挂到 parent（默认为 document.body）。
   *
   * - 未挂载：按需创建根元素并 append，返回 this。
   * - 已挂载到同一个 parent：幂等 no-op，返回 this。
   * - 已挂载到其他 parent：抛错，必须先 unmount()，避免重复插入。
   */
  mount(parent: MountTarget = document.body): this {
    if (this.#parent === parent) {
      return this;
    }
    if (this.#parent !== null) {
      throw new Error(
        'Component 已挂载到其他父节点；请先调用 unmount() 再重新挂载。',
      );
    }
    parent.appendChild(this.createElement());
    this.#parent = parent;
    return this;
  }

  /**
   * 从当前父节点移除根元素并清除挂载状态。
   *
   * 未挂载时幂等 no-op；根元素和实例状态会保留，可以再次 mount()。
   */
  unmount(): this {
    if (this.#parent === null) {
      return this;
    }
    this.createElement().remove();
    this.#parent = null;
    return this;
  }
}
