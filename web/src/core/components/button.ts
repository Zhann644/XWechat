import { Component } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

export type ButtonVariant = 'primary' | 'danger';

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
  .xw-button.is-danger {
    border-color: var(--xw-danger);
    background: var(--xw-danger);
    color: var(--xw-primary-text);
  }
  .xw-button.is-danger:hover:not(:disabled) {
    border-color: var(--xw-danger-hover);
    background: var(--xw-danger-hover);
  }
  .xw-button.is-danger:active:not(:disabled) {
    border-color: var(--xw-danger-active);
    background: var(--xw-danger-active);
  }
  .xw-button.is-danger:disabled {
    border-color: transparent;
    background: var(--xw-danger-disabled);
    color: var(--xw-text-faint);
  }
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

  variant(variant: ButtonVariant): this {
    this.toggleClass('is-danger', variant === 'danger');
    return this;
  }
}

export function Button(label: string | number = ''): ButtonComponent {
  return new ButtonComponent(label);
}
