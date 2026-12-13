import {
  Component,
  type AttributeValue,
  type EventHandler,
} from '../component.js';

export interface InputOptions {
  /** 初始值，写入 input 元素的 value property。 */
  value?: string;
  placeholder?: string;
  type?: string;
  name?: string;
  disabled?: boolean;
  /** 输入回调；只在挂载期间触发。 */
  onInput?: (event: InputEvent) => void;
  /** change 回调；只在挂载期间触发。 */
  onChange?: (event: Event) => void;
  className?: string;
  /** 其余原生属性，同名时覆盖上面的快捷选项。 */
  attributes?: Record<string, AttributeValue>;
}

/** 声明式 input 控件。 */
export class Input extends Component {
  constructor(options: InputOptions = {}) {
    const {
      value,
      placeholder,
      type = 'text',
      name,
      disabled,
      onInput,
      onChange,
      className,
      attributes = {},
    } = options;

    const events: Record<string, EventHandler> = {};
    if (onInput !== undefined) {
      events['input'] = (event) => onInput(event as InputEvent);
    }
    if (onChange !== undefined) {
      events['change'] = onChange;
    }

    super({
      tag: 'input',
      attributes: {
        type,
        ...(placeholder === undefined ? {} : { placeholder }),
        ...(name === undefined ? {} : { name }),
        ...(disabled === undefined ? {} : { disabled }),
        ...(className === undefined ? {} : { class: className }),
        ...attributes,
      },
      ...(value === undefined ? {} : { props: { value } }),
      events,
    });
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
