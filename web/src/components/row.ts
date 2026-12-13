import {
  Component,
  registerChild,
  withChildren,
  type ChildrenCallback,
  type FlexOptions,
} from '../component.js';

export type RowOptions = FlexOptions;

/** 横向 flex 容器：子元件按回调中的声明顺序从左到右排列。 */
export class RowComponent extends Component {
  constructor(options: RowOptions = {}) {
    super('div');
    this.element.style.display = 'flex';
    this.element.style.flexDirection = 'row';
    this.element.style.alignItems = 'center';
    if (options.space !== undefined) {
      this.space(options.space);
    }
  }
}

export function Row(
  options?: RowOptions,
  children?: ChildrenCallback,
): RowComponent;
export function Row(children: ChildrenCallback): RowComponent;
export function Row(
  optionsOrChildren: RowOptions | ChildrenCallback = {},
  maybeChildren?: ChildrenCallback,
): RowComponent {
  if (typeof optionsOrChildren === 'function') {
    const row = new RowComponent();
    registerChild(row);
    withChildren(row, optionsOrChildren);
    return row;
  }

  const row = new RowComponent(optionsOrChildren);
  registerChild(row);
  if (maybeChildren !== undefined) {
    withChildren(row, maybeChildren);
  }
  return row;
}
