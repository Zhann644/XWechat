import { Component, registerChild } from '@/core/component.js';
import { collect, type AnySignal } from '@/core/signal.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'text',
  `
  .xw-text { display: inline-block; min-width: 0; }
  `,
);

export type TextContent = string | number | (() => string | number);

export class TextComponent extends Component {
  #content: TextContent;
  #dependencies: ReadonlySet<AnySignal> = new Set();
  readonly #unsubscribers = new Map<AnySignal, () => void>();

  constructor(content: TextContent = '') {
    super('span');
    this.className('xw-text');
    this.#content = content;
    this.render();
  }

  text(content: TextContent): this {
    this.#content = content;
    this.render();
    return this;
  }

  protected override onMount(): void {
    this.render();
  }

  protected override onUnmount(): void {
    this.unsubscribeAll();
  }

  protected override onDispose(): void {
    this.unsubscribeAll();
  }

  private render(): void {
    if (this.isDisposed) return;
    if (typeof this.#content === 'function') {
      const { value, dependencies } = collect(this.#content);
      this.element.textContent = String(value);
      this.#dependencies = dependencies;
    } else {
      this.element.textContent = String(this.#content);
      this.#dependencies = new Set();
    }
    this.syncSubscriptions();
  }

  private syncSubscriptions(): void {
    if (!this.isMounted) {
      this.unsubscribeAll();
      return;
    }
    for (const dependency of this.#dependencies) {
      const existing = this.#unsubscribers.get(dependency);
      if (existing === undefined) {
        this.#unsubscribers.set(
          dependency,
          dependency.subscribe(() => {
            this.render();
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

  private unsubscribeAll(): void {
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
