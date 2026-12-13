import { Component, registerChild } from '../component.js';

export interface TextAreaOptions {
  placeholder?: string;
  value?: string;
  rows?: number;
}

/** 多行文本输入，行为与 Input 对齐，但支持换行（包括 Shift + Enter）。 */
export class TextAreaComponent extends Component {
  #inputOff: (() => void) | null = null;
  #changeOff: (() => void) | null = null;

  constructor(options: TextAreaOptions = {}) {
    super('textarea');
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

  /** 设置输入回调；重复调用会替换上一个 onInput。 */
  onInput(listener: (event: InputEvent) => void): this {
    this.#inputOff?.();
    this.#inputOff = this.listenTo('self', 'input', (event) => {
      listener(event as InputEvent);
    });
    return this;
  }

  /** 设置 change 回调；重复调用会替换上一个 onChange。 */
  onChange(listener: (event: Event) => void): this {
    this.#changeOff?.();
    this.#changeOff = this.listenTo('self', 'change', listener);
    return this;
  }

  placeholder(value: string): this {
    this.textAreaElement.placeholder = value;
    return this;
  }

  /** 根元素，已收窄为 HTMLTextAreaElement。 */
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
  const normalized: TextAreaOptions =
    typeof options === 'string' ? { placeholder: options } : options;
  const textArea = new TextAreaComponent(normalized);
  registerChild(textArea);
  return textArea;
}
