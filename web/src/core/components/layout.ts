import {
  Component,
  registerChild,
  withChildren,
  type ChildrenCallback,
  type FlexOptions,
} from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'layout',
  `
  .xw-col { display: flex; flex-direction: column; min-width: 0; gap: var(--xw-gap, 0); }
  .xw-row { display: flex; flex-direction: row; align-items: center; min-width: 0; gap: var(--xw-gap, 0); }
  `,
);

export class ColumnComponent extends Component {
  constructor(options: FlexOptions = {}) {
    super('div');
    this.className('xw-col');
    if (options.space !== undefined) {
      this.style('--xw-gap', options.space);
    }
  }
}

export class RowComponent extends Component {
  constructor(options: FlexOptions = {}) {
    super('div');
    this.className('xw-row');
    if (options.space !== undefined) {
      this.style('--xw-gap', options.space);
    }
  }
}

export function Column(
  options?: FlexOptions,
  children?: ChildrenCallback,
): ColumnComponent;
export function Column(children: ChildrenCallback): ColumnComponent;
export function Column(
  optionsOrChildren: FlexOptions | ChildrenCallback = {},
  maybeChildren?: ChildrenCallback,
): ColumnComponent {
  const isChildren = typeof optionsOrChildren === 'function';
  const column = new ColumnComponent(isChildren ? {} : optionsOrChildren);
  registerChild(column);
  const callback = isChildren ? optionsOrChildren : maybeChildren;
  if (callback !== undefined) {
    withChildren(column, callback);
  }
  return column;
}

export function Row(
  options?: FlexOptions,
  children?: ChildrenCallback,
): RowComponent;
export function Row(children: ChildrenCallback): RowComponent;
export function Row(
  optionsOrChildren: FlexOptions | ChildrenCallback = {},
  maybeChildren?: ChildrenCallback,
): RowComponent {
  const isChildren = typeof optionsOrChildren === 'function';
  const row = new RowComponent(isChildren ? {} : optionsOrChildren);
  registerChild(row);
  const callback = isChildren ? optionsOrChildren : maybeChildren;
  if (callback !== undefined) {
    withChildren(row, callback);
  }
  return row;
}
