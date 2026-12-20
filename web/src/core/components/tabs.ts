import { Button, type ButtonComponent } from '@/core/components/button.js';
import {
  Column,
  ColumnComponent,
  RowComponent,
} from '@/core/components/layout.js';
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
  .xw-tabs-content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .xw-tabs-panel {
    display: none;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
  }
  .xw-tabs-panel.is-active {
    display: flex;
    flex-direction: column;
  }
  `,
);

interface TabEntry {
  readonly trigger: ButtonComponent;
  readonly panel: ColumnComponent;
}

export class TabsComponent extends RowComponent {
  readonly #nav: ColumnComponent;
  readonly #content: ColumnComponent;
  readonly #tabs: TabEntry[] = [];
  #active = -1;

  constructor() {
    super();
    this.className('xw-tabs');

    const nav = Column()
      .className('xw-tabs-nav')
      .attr('role', 'tablist')
      .attr('aria-orientation', 'vertical');
    const content = Column().className('xw-tabs-content');
    this.#nav = nav;
    this.#content = content;
    this.addChild(nav);
    this.addChild(content);
  }

  get activeIndex(): number {
    return this.#active;
  }

  tab(label: string, content: Component): this {
    const index = this.#tabs.length;
    const trigger = Button(label)
      .className('xw-tabs-trigger')
      .attr('role', 'tab')
      .attr('aria-selected', false);
    trigger.onClick(() => this.select(index));

    const panel = Column(content)
      .className('xw-tabs-panel')
      .attr('role', 'tabpanel');

    this.#tabs.push({ trigger, panel });
    this.#nav.addChild(trigger);
    this.#content.addChild(panel);

    if (index === 0) this.select(0);
    return this;
  }

  select(index: number): this {
    if (
      index === this.#active ||
      index < 0 ||
      index >= this.#tabs.length
    )
      return this;

    this.#active = index;
    this.#tabs.forEach((tab, tabIndex) => {
      const active = tabIndex === index;
      tab.trigger.toggleClass('is-active', active);
      tab.panel.toggleClass('is-active', active);
      tab.trigger.attr('aria-selected', active);
    });
    return this;
  }
}

export function Tabs(): TabsComponent {
  return new TabsComponent();
}
