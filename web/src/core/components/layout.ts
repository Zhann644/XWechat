import { Component, type Size } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'layout',
  `
  .xw-col {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: var(--xw-gap, 0);
    padding: var(--xw-padding, 0);
  }
  .xw-row {
    display: flex;
    flex-direction: row;
    align-items: center;
    min-width: 0;
    gap: var(--xw-gap, 0);
    padding: var(--xw-padding, 0);
  }
  `,
);

export class ColumnComponent extends Component {
  constructor() {
    super('div');
    this.className('xw-col');
  }

  padding(padding: Size): this {
    this.style('--xw-padding', padding);
    return this;
  }
}

export class RowComponent extends Component {
  constructor() {
    super('div');
    this.className('xw-row');
  }

  padding(padding: Size): this {
    this.style('--xw-padding', padding);
    return this;
  }
}

export function Column(...children: Component[]): ColumnComponent {
  return new ColumnComponent().addChildren(children);
}

export function Row(...children: Component[]): RowComponent {
  return new RowComponent().addChildren(children);
}
