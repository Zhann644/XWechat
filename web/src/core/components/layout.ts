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
  .xw-empty {
    flex: 1;
  }
  `,
);

export type CenterAxis = 'horizontal' | 'vertical' | 'both';

abstract class FlexComponent extends Component {
  readonly #direction: 'row' | 'column';

  protected constructor(tag: string, direction: 'row' | 'column') {
    super(tag);
    this.#direction = direction;
    this.className(direction === 'row' ? 'xw-row' : 'xw-col');
  }

  padding(padding: Size): this {
    this.style('--xw-padding', padding);
    return this;
  }

  gap(gap: Size): this {
    this.style('--xw-gap', gap);
    return this;
  }

  flex(value: number | string = 1): this {
    return this.style(
      'flex',
      typeof value === 'number' ? String(value) : value,
    );
  }

  center(axis: CenterAxis = 'both'): this {
    const horizontal = axis === 'horizontal' || axis === 'both';
    const vertical = axis === 'vertical' || axis === 'both';

    if (this.#direction === 'column') {
      if (horizontal) this.style('align-items', 'center');
      if (vertical) this.style('justify-content', 'center');
    } else {
      if (horizontal) this.style('justify-content', 'center');
      if (vertical) this.style('align-items', 'center');
    }

    return this;
  }
}

export class ColumnComponent extends FlexComponent {
  constructor() {
    super('div', 'column');
  }
}

export class RowComponent extends FlexComponent {
  constructor() {
    super('div', 'row');
  }
}

export class EmptyComponent extends Component {
  constructor() {
    super('div');
    this.className('xw-empty');
  }
}

export function Column(...children: Component[]): ColumnComponent {
  return new ColumnComponent().addChildren(children);
}

export function Row(...children: Component[]): RowComponent {
  return new RowComponent().addChildren(children);
}

export function Empty(): EmptyComponent {
  return new EmptyComponent();
}
