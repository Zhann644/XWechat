import { Component, registerChild } from '../component.js';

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
    this.inputElement.type = options.type ?? 'text';
    if (options.placeholder !== undefined) {
      this.inputElement.placeholder = options.placeholder;
    }
    if (options.value !== undefined) {
      this.inputElement.value = options.value;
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
    this.inputElement.placeholder = value;
    return this;
  }

  /** 根元素，已收窄为 HTMLInputElement。 */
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
  const normalized: InputOptions =
    typeof options === 'string' ? { placeholder: options } : options;
  const input = new InputComponent(normalized);
  registerChild(input);
  return input;
}
