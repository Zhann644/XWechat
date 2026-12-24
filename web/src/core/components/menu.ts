import { ButtonComponent } from '@/core/components/button.js';
import { ColumnComponent } from '@/core/components/layout.js';
import type { Component } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'menu',
  `
  .xw-menu {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 160px;
    padding: 4px;
    border: 1px solid var(--xw-border-strong);
    border-radius: 10px;
    background: var(--xw-elevated);
    box-shadow: var(--xw-shadow);
  }
  .xw-menu-item {
    width: 100%;
    height: 30px;
    padding: 0 10px;
    justify-content: flex-start;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--xw-text);
    font-size: 12px;
    font-weight: 400;
    text-align: left;
  }
  .xw-menu-item:hover:not(:disabled) {
    background: var(--xw-hover);
    color: var(--xw-text);
  }
  .xw-menu-item:active:not(:disabled) {
    background: var(--xw-hover);
    color: var(--xw-text);
  }
  .xw-menu-item.is-selected {
    background: var(--xw-primary-soft);
  }
  .xw-menu-item.is-selected:hover:not(:disabled),
  .xw-menu-item.is-selected:active:not(:disabled) {
    background: var(--xw-primary-soft);
    color: var(--xw-text);
  }
  `,
);

export class MenuComponent extends ColumnComponent {
  constructor() {
    super();
    this.className('xw-menu').attr('role', 'menu');
  }
}

export class MenuItemComponent extends ButtonComponent {
  constructor(label: string | number = '') {
    super(label);
    this.className('xw-menu-item').attr('role', 'menuitem');
  }
}

export function Menu(...children: Component[]): MenuComponent {
  return new MenuComponent().addChildren(children);
}

export function MenuItem(label: string | number = ''): MenuItemComponent {
  return new MenuItemComponent(label);
}
