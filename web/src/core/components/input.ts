import { Component, registerChild } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'input',
  `
  .xw-input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--xw-border-strong);
    outline: none;
    background: var(--xw-input);
    color: var(--xw-text);
    font: inherit;
  }
  .xw-input::placeholder { color: var(--xw-text-faint); }
  .xw-input:focus { border-color: var(--xw-focus); }
  `,
);

export interface InputOptions {
  placeholder?: string;
  value?: string;
  type?: string;
}

export class InputComponent extends Component {
  #inputOff: (() => void) | null = null;
  #changeOff: (() => void) | null = null;

  constructor(options: InputOptions = {}) {
    super('input');
    this.className('xw-input');
    this.inputElement.type = options.type ?? 'text';
    if (options.placeholder !== undefined) {
      this.inputElement.placeholder = options.placeholder;
    }
    if (options.value !== undefined) {
      this.inputElement.value = options.value;
    }
  }

  onInput(listener: (event: InputEvent) => void): this {
    this.#inputOff?.();
    const handler: EventListener = (event) => {
      listener(event as InputEvent);
    };
    this.on('input', handler);
    this.#inputOff = () => {};
    return this;
  }

  onChange(listener: (event: Event) => void): this {
    this.#changeOff?.();
    this.on('change', listener);
    this.#changeOff = () => {};
    return this;
  }

  get inputElement(): HTMLInputElement {
    return this.element as HTMLInputElement;
  }

  get value(): string {
    return this.inputElement.value;
  }

  set value(value: string) {
    this.inputElement.value = value;
  }
}

export function Input(options: InputOptions | string = {}): InputComponent {
  const normalized = typeof options === 'string' ? { placeholder: options } : options;
  const input = new InputComponent(normalized);
  registerChild(input);
  return input;
}
