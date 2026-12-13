import { Component, registerChild } from '../component.js';

export class ButtonComponent extends Component {
  #clickOff: (() => void) | null = null;

  constructor(label: string | number = '') {
    super('button');
    this.buttonElement.type = 'button';
    this.buttonElement.textContent = String(label);
  }

  /** 设置点击回调；重复调用会替换上一个 onClick。 */
  onClick(listener: (event: MouseEvent) => void): this {
    this.#clickOff?.();
    this.#clickOff = this.listenTo('self', 'click', (event) => {
      listener(event as MouseEvent);
    });
    return this;
  }

  /** 根元素，已收窄为 HTMLButtonElement。 */
  get buttonElement(): HTMLButtonElement {
    return this.element as HTMLButtonElement;
  }
}

export function Button(label: string | number = ''): ButtonComponent {
  const button = new ButtonComponent(label);
  registerChild(button);
  return button;
}
