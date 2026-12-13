import {
  Component,
  registerChild,
  withChildren,
  type ChildrenCallback,
  type FlexOptions,
} from '../component.js';

export type ColumnOptions = FlexOptions;

/** 纵向 flex 容器：子元件按回调中的声明顺序从上到下排列。 */
export class ColumnComponent extends Component {
  constructor(options: ColumnOptions = {}) {
    super('div');
    this.element.style.display = 'flex';
    this.element.style.flexDirection = 'column';
    if (options.space !== undefined) {
      this.space(options.space);
    }
  }
}

export function Column(
  options?: ColumnOptions,
  children?: ChildrenCallback,
): ColumnComponent;
export function Column(children: ChildrenCallback): ColumnComponent;
export function Column(
  optionsOrChildren: ColumnOptions | ChildrenCallback = {},
  maybeChildren?: ChildrenCallback,
): ColumnComponent {
  if (typeof optionsOrChildren === 'function') {
    const column = new ColumnComponent();
    registerChild(column);
    withChildren(column, optionsOrChildren);
    return column;
  }

  const column = new ColumnComponent(optionsOrChildren);
  registerChild(column);
  if (maybeChildren !== undefined) {
    withChildren(column, maybeChildren);
  }
  return column;
}
