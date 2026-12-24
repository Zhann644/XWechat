import { Button, type ButtonComponent } from '@/core/components/button.js';
import {
  Column,
  ColumnComponent,
  RowComponent,
} from '@/core/components/layout.js';
import { Pages, type PagesComponent } from '@/core/components/pages.js';
import type { Component } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'tabs',
  `
  .xw-tabs {
    display: flex;
    flex-direction: row;
    align-items: stretch;
    gap: 18px;
    min-width: 0;
    min-height: 0;
    max-height: 100%;
  }
  .xw-tabs-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 112px;
    flex: 0 0 112px;
    min-height: 0;
    overflow-y: auto;
    padding-right: 12px;
    border-right: 1px solid var(--xw-border);
  }
  .xw-tabs-trigger {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    justify-content: flex-start;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--xw-text-muted);
    font-size: 12px;
    font-weight: 500;
    text-align: left;
  }
  .xw-tabs-trigger:hover:not(:disabled) {
    background: var(--xw-hover);
    color: var(--xw-text);
  }
  .xw-tabs-trigger.is-active {
    background: var(--xw-primary-soft);
    color: var(--xw-text);
  }
  .xw-tabs-content .xw-pages-panel {
    overflow-y: auto;
  }
  `,
);

interface TabEntry {
  readonly trigger: ButtonComponent;
  readonly key: string;
}

export class TabsComponent extends RowComponent {
  readonly #nav: ColumnComponent;
  readonly #pages: PagesComponent;
  readonly #tabs: TabEntry[] = [];
  #unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    this.className('xw-tabs');

    const nav = Column()
      .className('xw-tabs-nav')
      .attr('role', 'tablist')
      .attr('aria-orientation', 'vertical');
    const pages = Pages().className('xw-tabs-content');
    this.#nav = nav;
    this.#pages = pages;
    this.addChild(nav);
    this.addChild(pages);
  }

  protected override onMount(): void {
    this.#unsubscribe = this.#pages.subscribePage(() => this.sync());
    this.sync();
  }

  protected override onUnmount(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  protected override onDispose(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  get activeIndex(): number {
    const current = this.#pages.currentPage;
    if (current === undefined) return -1;
    return this.#tabs.findIndex((tab) => tab.key === current);
  }

  tab(label: string, content: Component): this {
    const index = this.#tabs.length;
    const key = String(index);
    const trigger = Button(label)
      .className('xw-tabs-trigger')
      .attr('role', 'tab')
      .attr('aria-selected', false);
    trigger.onClick(() => this.select(index));

    content.attr('role', 'tabpanel');
    this.#tabs.push({ trigger, key });
    this.#nav.addChild(trigger);
    this.#pages.page(key, content);
    this.sync();
    return this;
  }

  select(index: number): this {
    if (index < 0 || index >= this.#tabs.length) return this;
    const key = this.#tabs[index]?.key;
    if (key === undefined) return this;
    this.#pages.select(key);
    return this;
  }

  private sync(): void {
    const current = this.#pages.currentPage;
    for (const tab of this.#tabs) {
      const active = tab.key === current;
      tab.trigger.toggleClass('is-active', active);
      tab.trigger.attr('aria-selected', active);
    }
  }
}

export function Tabs(): TabsComponent {
  return new TabsComponent();
}
