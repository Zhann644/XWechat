import { Component, registerChild } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'textarea',
  `
  .xw-textarea {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--xw-border-strong);
    outline: none;
    background: var(--xw-input);
    color: var(--xw-text);
    font: inherit;
    resize: none;
  }
  .xw-textarea::placeholder { color: var(--xw-text-faint); }
  .xw-textarea:focus { border-color: var(--xw-focus); }
  `,
);

export interface TextAreaOptions {
  placeholder?: string;
  value?: string;
  rows?: number;
}

export class TextAreaComponent extends Component {
  constructor(options: TextAreaOptions = {}) {
    super('textarea');
    this.className('xw-textarea');
    if (options.placeholder !== undefined) {
      this.textAreaElement.placeholder = options.placeholder;
    }
    if (options.value !== undefined) {
      this.textAreaElement.value = options.value;
    }
    if (options.rows !== undefined) {
      this.textAreaElement.rows = options.rows;
    }
  }

  onInput(listener: (event: InputEvent) => void): this {
    this.on('input', (event) => {
      listener(event as InputEvent);
    });
    return this;
  }

  get textAreaElement(): HTMLTextAreaElement {
    return this.element as HTMLTextAreaElement;
  }

  get value(): string {
    return this.textAreaElement.value;
  }

  set value(value: string) {
    this.textAreaElement.value = value;
  }
}

export function TextArea(
  options: TextAreaOptions | string = {},
): TextAreaComponent {
  const normalized = typeof options === 'string' ? { placeholder: options } : options;
  const textarea = new TextAreaComponent(normalized);
  registerChild(textarea);
  return textarea;
}
