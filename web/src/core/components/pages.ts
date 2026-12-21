import type { Component } from '@/core/component.js';
import { ColumnComponent } from '@/core/components/layout.js';
import { Signal } from '@/core/signal.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'pages',
  `
  .xw-pages {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .xw-pages-panel {
    display: none;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
  .xw-pages-panel.is-active {
    display: flex;
    flex-direction: column;
  }
  `,
);

type PageContent = Component | (() => Component);

interface PageEntry {
  readonly key: string;
  readonly content: PageContent;
  view?: Component;
}

export class PagesComponent extends ColumnComponent {
  readonly #entries = new Map<string, PageEntry>();
  readonly #current = new Signal<string | undefined>(undefined);

  constructor() {
    super();
    this.className('xw-pages');
  }

  get currentPage(): string | undefined {
    return this.#current.value;
  }

  subscribePage(listener: (page: string) => void): () => void {
    return this.#current.subscribe((page) => {
      if (page !== undefined) listener(page);
    });
  }

  page(key: string, content: PageContent): this {
    this.#entries.set(key, { key, content });
    if (this.#current.value === undefined) this.select(key);
    return this;
  }

  select(key: string): this {
    if (this.#current.value === key) return this;
    const entry = this.#entries.get(key);
    if (entry === undefined) return this;
    this.showPage(key, entry);
    this.#current.value = key;
    return this;
  }

  protected override onMount(): void {
    const key = this.#current.value;
    if (key === undefined) return;
    const entry = this.#entries.get(key);
    if (entry === undefined) return;
    const view = this.ensureView(entry);
    view.toggleClass('is-active', true);
    if (!view.isMounted) view.mount(this.element);
  }

  protected override onUnmount(): void {
    const key = this.#current.value;
    if (key === undefined) return;
    const view = this.#entries.get(key)?.view;
    if (view?.isMounted) view.unmount();
  }

  protected override onDispose(): void {
    for (const entry of this.#entries.values()) entry.view?.dispose();
    this.#entries.clear();
  }

  private showPage(key: string, entry: PageEntry): void {
    const previous = this.#current.value;
    if (previous !== undefined) {
      const old = this.#entries.get(previous);
      if (old?.view !== undefined) {
        old.view.toggleClass('is-active', false);
        if (old.view.isMounted) old.view.unmount();
      }
    }

    const view = this.ensureView(entry);
    view.toggleClass('is-active', true);
    if (this.isMounted && !view.isMounted) view.mount(this.element);
    this.#entries.set(key, entry);
  }

  private ensureView(entry: PageEntry): Component {
    if (entry.view !== undefined) return entry.view;
    const view =
      typeof entry.content === 'function'
        ? entry.content()
        : entry.content;
    view.className('xw-pages-panel').attr('data-page-key', entry.key);
    entry.view = view;
    return view;
  }
}

export function Pages(): PagesComponent {
  return new PagesComponent();
}
