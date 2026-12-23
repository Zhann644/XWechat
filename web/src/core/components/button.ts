import { Component } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'button',
  `
  .xw-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 36px;
    margin: 0;
    padding: 0 16px;
    border: 1px solid var(--xw-border-strong);
    border-radius: 10px;
    background: var(--xw-primary);
    color: var(--xw-primary-text);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .xw-button:disabled { cursor: not-allowed; background: var(--xw-primary-disabled); }
  .xw-button:hover:not(:disabled) { background: var(--xw-primary-hover); }
  .xw-button:active:not(:disabled) { background: var(--xw-primary-active); }
  .xw-button:focus-visible { outline: 2px solid var(--xw-primary-ring); outline-offset: 2px; }
  `,
);

export class ButtonComponent extends Component {
  constructor(label: string | number = '') {
    super('button');
    this.className('xw-button');
    this.element.setAttribute('type', 'button');
    this.element.textContent = String(label);
  }

  get buttonElement(): HTMLButtonElement {
    return this.element as HTMLButtonElement;
  }

  text(label: string | number): this {
    this.element.textContent = String(label);
    return this;
  }

  onClick(listener: (event: MouseEvent) => void): this {
    this.on('click', (event) => {
      listener(event as MouseEvent);
    });
    return this;
  }
}

export function Button(label: string | number = ''): ButtonComponent {
  return new ButtonComponent(label);
}
