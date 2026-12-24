import type { Component } from '@/core/component.js';
import { ColumnComponent } from '@/core/components/layout.js';
import { Signal } from '@/core/signal.js';
import { registerStyle } from '@/core/style.js';

const LEAVE_DURATION = 160;

export type PageDirection = 'up' | 'down' | 'left' | 'right' | 'none';

interface DirectionVector {
  readonly x: string;
  readonly y: string;
}

const ENTER_VECTORS: Record<PageDirection, DirectionVector> = {
  up: { x: '0px', y: '4px' },
  down: { x: '0px', y: '-4px' },
  left: { x: '4px', y: '0px' },
  right: { x: '-4px', y: '0px' },
  none: { x: '0px', y: '0px' },
};

const LEAVE_VECTORS: Record<PageDirection, DirectionVector> = {
  up: { x: '0px', y: '-4px' },
  down: { x: '0px', y: '4px' },
  left: { x: '-4px', y: '0px' },
  right: { x: '4px', y: '0px' },
  none: { x: '0px', y: '0px' },
};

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
    animation: xw-pages-in var(--xw-duration) var(--xw-ease) both;
  }
  .xw-pages-panel.is-leaving {
    display: flex;
    flex-direction: column;
    pointer-events: none;
    animation: xw-pages-out ${LEAVE_DURATION}ms ease-in both;
  }
  @keyframes xw-pages-in {
    from {
      opacity: 0;
      transform: translate(
        var(--xw-pages-enter-x, 0px),
        var(--xw-pages-enter-y, 4px)
      );
    }
    to { opacity: 1; transform: translate(0, 0); }
  }
  @keyframes xw-pages-out {
    from { opacity: 1; transform: translate(0, 0); }
    to {
      opacity: 0;
      transform: translate(
        var(--xw-pages-leave-x, 0px),
        var(--xw-pages-leave-y, 4px)
      );
    }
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
  #visibleView: Component | undefined;
  #pendingKey: string | undefined;
  #leaveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.className('xw-pages');
    this.leave('down').enter('up');
  }

  enter(direction: PageDirection): this {
    return this.applyDirection('enter', ENTER_VECTORS[direction]);
  }

  leave(direction: PageDirection): this {
    return this.applyDirection('leave', LEAVE_VECTORS[direction]);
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

    this.cancelPendingTransition();
    this.#current.value = key;
    if (!this.isMounted) return this;

    if (this.#visibleView === undefined) {
      this.mountPage(key);
      return this;
    }

    this.#visibleView.toggleClass('is-active', false);
    this.#visibleView.toggleClass('is-leaving', true);
    this.#pendingKey = key;
    this.#leaveTimer = setTimeout(
      () => this.completeTransition(),
      LEAVE_DURATION,
    );
    return this;
  }

  protected override onMount(): void {
    const key = this.#current.value;
    if (key !== undefined) this.mountPage(key);
  }

  protected override onUnmount(): void {
    this.cancelPendingTransition();
    const view = this.#visibleView;
    this.#visibleView = undefined;
    if (view !== undefined) {
      view.toggleClass('is-active', false);
      view.toggleClass('is-leaving', false);
      if (view.isMounted) view.unmount();
    }
  }

  protected override onDispose(): void {
    this.cancelPendingTransition();
    for (const entry of this.#entries.values()) entry.view?.dispose();
    this.#entries.clear();
  }

  private mountPage(key: string): void {
    const entry = this.#entries.get(key);
    if (entry === undefined) return;
    const view = this.ensureView(entry);
    view.toggleClass('is-leaving', false);
    view.toggleClass('is-active', true);
    if (this.isMounted && !view.isMounted) view.mount(this.element);
    this.#visibleView = view;
  }

  private completeTransition(): void {
    this.#leaveTimer = undefined;
    const pending = this.#pendingKey;
    this.#pendingKey = undefined;
    const leaving = this.#visibleView;
    this.#visibleView = undefined;
    if (leaving !== undefined) {
      leaving.toggleClass('is-leaving', false);
      if (leaving.isMounted) leaving.unmount();
    }
    if (pending !== undefined) this.mountPage(pending);
  }

  private cancelPendingTransition(): void {
    if (this.#pendingKey === undefined) return;
    this.#pendingKey = undefined;
    if (this.#leaveTimer !== undefined) {
      clearTimeout(this.#leaveTimer);
      this.#leaveTimer = undefined;
    }
    const leaving = this.#visibleView;
    this.#visibleView = undefined;
    if (leaving !== undefined) {
      leaving.toggleClass('is-leaving', false);
      if (leaving.isMounted) leaving.unmount();
    }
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

  private applyDirection(
    phase: 'enter' | 'leave',
    vector: DirectionVector,
  ): this {
    return this.style(`--xw-pages-${phase}-x`, vector.x).style(
      `--xw-pages-${phase}-y`,
      vector.y,
    );
  }
}

export function Pages(): PagesComponent {
  return new PagesComponent();
}
