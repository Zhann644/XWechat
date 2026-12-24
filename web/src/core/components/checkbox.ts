import { Component } from '@/core/component.js';
import { Icon } from '@/core/components/icon.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'checkbox',
  `
  .xw-checkbox {
    position: relative;
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    user-select: none;
  }
  .xw-checkbox-input {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    opacity: 0;
  }
  .xw-checkbox-box {
    width: 16px;
    height: 16px;
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--xw-border-strong);
    border-radius: 4px;
    background: var(--xw-input);
    color: transparent;
    transition:
      background var(--xw-duration) var(--xw-ease),
      border-color var(--xw-duration) var(--xw-ease),
      color var(--xw-duration) var(--xw-ease);
  }
  .xw-checkbox-input:checked + .xw-checkbox-box {
    border-color: var(--xw-primary);
    background: var(--xw-primary);
    color: var(--xw-primary-text);
  }
  .xw-checkbox-input:focus-visible + .xw-checkbox-box {
    outline: 2px solid var(--xw-primary-ring);
    outline-offset: 2px;
  }
  .xw-checkbox-input:disabled + .xw-checkbox-box { opacity: 0.45; }
  `,
);

class CheckboxInputComponent extends Component {
  constructor() {
    super('input');
    this.className('xw-checkbox-input').attr('type', 'checkbox');
  }
}

class CheckboxBoxComponent extends Component {
  constructor() {
    super('span');
    this.className('xw-checkbox-box');
    this.addChild(Icon('check').size(12));
  }
}

export class CheckboxComponent extends Component {
  readonly #input: CheckboxInputComponent;

  constructor() {
    super('label');
    this.className('xw-checkbox');

    const input = new CheckboxInputComponent();
    this.#input = input;
    this.addChild(input);
    this.addChild(new CheckboxBoxComponent());
  }

  get checked(): boolean {
    return (this.#input.element as HTMLInputElement).checked;
  }

  set checked(value: boolean) {
    (this.#input.element as HTMLInputElement).checked = value;
  }

  onChange(listener: (checked: boolean) => void): this {
    this.#input.on('change', () => listener(this.checked));
    return this;
  }

  disabled(disabled = true): this {
    (this.#input.element as HTMLInputElement).disabled = disabled;
    return this;
  }
}

export function Checkbox(): CheckboxComponent {
  return new CheckboxComponent();
}
