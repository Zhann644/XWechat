import { Component, type AttributeValue } from '../component.js';

export interface TextOptions {
  text: string | number;
  /** 承载文本的标签，默认 span。 */
  tag?: string;
  className?: string;
  /** 其余原生属性。 */
  attributes?: Record<string, AttributeValue>;
}

/** 声明式文本控件；默认渲染为 span。 */
export class Text extends Component {
  constructor(options: TextOptions | string | number = '') {
    const normalized: TextOptions =
      typeof options === 'string' || typeof options === 'number'
        ? { text: options }
        : options;

    super({
      tag: normalized.tag ?? 'span',
      attributes: {
        ...(normalized.className === undefined
          ? {}
          : { class: normalized.className }),
        ...(normalized.attributes ?? {}),
      },
      children: normalized.text,
    });
  }

  get text(): string {
    return this.element.textContent ?? '';
  }

  set text(value: string) {
    this.element.textContent = value;
  }
}
