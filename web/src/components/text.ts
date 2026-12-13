import { Component, registerChild } from '../component.js';
import { collect, type AnySignal } from '../signal.js';

/** 文本内容：静态值，或读取 Signal 的计算函数。 */
export type TextContent = string | number | (() => string | number);

/**
 * 文本元件：默认渲染为 span。
 *
 * 传入函数时，创建时计算一次；挂载时订阅函数中读取过的 Signal，
 * unmount 时取消订阅，重新 mount 时重新计算并订阅。
 */
export class TextComponent extends Component {
  #content: TextContent;
  #dependencies: ReadonlySet<AnySignal> = new Set();
  #unsubscribers = new Map<AnySignal, () => void>();

  constructor(content: TextContent = '') {
    super('span');
    this.element.style.display = 'inline-block';
    this.#content = content;
    this.#render();
  }

  /** 更新文本内容；传入函数时可继续响应 Signal。 */
  text(content: TextContent): this {
    this.#content = content;
    this.#render();
    return this;
  }

  protected override onMount(): void {
    // 重新计算一次，补齐 unmount 期间发生的变化，然后订阅。
    this.#render();
  }

  protected override onUnmount(): void {
    this.#unsubscribeAll();
  }

  protected override onDispose(): void {
    this.#unsubscribeAll();
  }

  #render(): void {
    const content = this.#content;
    if (typeof content === 'function') {
      const { value, dependencies } = collect(content);
      this.element.textContent = String(value);
      this.#dependencies = dependencies;
    } else {
      this.element.textContent = String(content);
      this.#dependencies = new Set();
    }

    if (this.isMounted) {
      this.#syncSubscriptions();
    }
  }

  #syncSubscriptions(): void {
    if (!this.isMounted || this.isDisposed) {
      this.#unsubscribeAll();
      return;
    }

    for (const dependency of this.#dependencies) {
      if (!this.#unsubscribers.has(dependency)) {
        this.#unsubscribers.set(
          dependency,
          dependency.subscribe(() => {
            this.#refresh();
          }),
        );
      }
    }

    for (const [dependency, unsubscribe] of [...this.#unsubscribers]) {
      if (!this.#dependencies.has(dependency)) {
        unsubscribe();
        this.#unsubscribers.delete(dependency);
      }
    }
  }

  #refresh(): void {
    if (this.isDisposed || !this.isMounted) {
      return;
    }
    this.#render();
  }

  #unsubscribeAll(): void {
    for (const unsubscribe of this.#unsubscribers.values()) {
      unsubscribe();
    }
    this.#unsubscribers.clear();
  }
}

export function Text(content: TextContent = ''): TextComponent {
  const text = new TextComponent(content);
  registerChild(text);
  return text;
}
