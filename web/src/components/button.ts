import {
  Component,
  type AttributeValue,
  type ComponentChild,
  type EventHandler,
} from '../component.js';

export interface ButtonOptions {
  /** 按钮文字，也可以传入 Text 元件或原生节点。 */
  label?: ComponentChild;
  /** 原生 button type，默认 button。 */
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  /** 点击回调；只在挂载期间触发。 */
  onClick?: (event: MouseEvent) => void;
  className?: string;
  /** 其余原生属性，同名时覆盖上面的快捷选项。 */
  attributes?: Record<string, AttributeValue>;
}

/** 声明式 button 控件。 */
export class Button extends Component {
  constructor(options: ButtonOptions = {}) {
    const {
      label = '',
      type = 'button',
      disabled,
      onClick,
      className,
      attributes = {},
    } = options;

    const events: Record<string, EventHandler> =
      onClick === undefined
        ? {}
        : { click: (event) => onClick(event as MouseEvent) };

    super({
      tag: 'button',
      attributes: {
        type,
        ...(disabled === undefined ? {} : { disabled }),
        ...(className === undefined ? {} : { class: className }),
        ...attributes,
      },
      children: label,
      events,
    });
  }

  /** 根元素，已收窄为 HTMLButtonElement。 */
  get buttonElement(): HTMLButtonElement {
    return this.element as HTMLButtonElement;
  }
}
