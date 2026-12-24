import { registerStyle } from '@/core/style.js';
import { TypographyComponent } from '@/core/components/typography.js';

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

export class InputComponent extends TypographyComponent {
  constructor() {
    super('input');
    this.className('xw-input');
    this.inputElement.type = 'text';
  }

  placeholder(value: string): this {
    this.inputElement.placeholder = value;
    return this;
  }

  type(value: string): this {
    this.inputElement.type = value;
    return this;
  }

  onInput(listener: (event: InputEvent) => void): this {
    this.on('input', (event) => {
      listener(event as InputEvent);
    });
    return this;
  }

  onChange(listener: (event: Event) => void): this {
    this.on('change', listener);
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

export function Input(): InputComponent {
  return new InputComponent();
}
