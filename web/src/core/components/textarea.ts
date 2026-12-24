import { registerStyle } from '@/core/style.js';
import { TypographyComponent } from '@/core/components/typography.js';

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

export class TextAreaComponent extends TypographyComponent {
  constructor() {
    super('textarea');
    this.className('xw-textarea');
  }

  placeholder(value: string): this {
    this.textAreaElement.placeholder = value;
    return this;
  }

  rows(value: number): this {
    this.textAreaElement.rows = value;
    return this;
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

export function TextArea(): TextAreaComponent {
  return new TextAreaComponent();
}
