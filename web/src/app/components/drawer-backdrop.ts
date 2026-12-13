import { ColumnComponent } from '../../index.js';
import { registerChild } from '../../component.js';

/** 窄屏抽屉背后的遮罩，点击后发出关闭事件。 */
export class DrawerBackdropComponent extends ColumnComponent {
  #onClose: (() => void) | null = null;

  constructor() {
    super();
    this.className('xw-drawer-backdrop')
      .attr('data-testid', 'drawer-backdrop')
      .attr('aria-hidden', 'true')
      .style('display', 'none');
    this.on('click', () => {
      this.#onClose?.();
    });
  }

  /** 添加关闭监听；重复调用会替换上一个监听。 */
  onClose(listener: () => void): this {
    this.#onClose = listener;
    return this;
  }

  setOpen(open: boolean): void {
    this.style('display', open ? 'block' : 'none').attr(
      'aria-hidden',
      String(!open),
    );
  }
}

export function DrawerBackdrop(): DrawerBackdropComponent {
  const backdrop = new DrawerBackdropComponent();
  registerChild(backdrop);
  return backdrop;
}
