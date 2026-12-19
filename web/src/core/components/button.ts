import { Component, registerChild } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'button',
  `
  .xw-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .xw-button:disabled { cursor: not-allowed; }
  `,
);

export class ButtonComponent extends Component {
  #clickOff: (() => void) | null = null;

  constructor(label: string | number = '') {
    super('button');
    this.className('xw-button');
    this.element.setAttribute('type', 'button');
    this.element.textContent = String(label);
  }

  get buttonElement(): HTMLButtonElement {
    return this.element as HTMLButtonElement;
  }

  onClick(listener: (event: MouseEvent) => void): this {
    this.#clickOff?.();
    const handler: EventListener = (event) => {
      listener(event as MouseEvent);
    };
    this.on('click', handler);
    // on() does not return an off; replace by rebuilding the binding is
    // intentionally avoided in the new core. One listener is enough for
    // the application code.
    this.#clickOff = () => {};
    return this;
  }
}

export function Button(label: string | number = ''): ButtonComponent {
  const button = new ButtonComponent(label);
  registerChild(button);
  return button;
}
