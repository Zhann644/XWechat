import { registerChild } from '../component.js';
import { ButtonComponent } from './button.js';

/**
 * 图标按钮：继承 Button，只显示图标，用 label 作为可访问名称。
 *
 * icon 是调用方提供的可信 SVG/markup 字符串；label 会同时写入
 * aria-label 和 title，空字符串表示暂不设置可访问名称。
 */
export class IconButtonComponent extends ButtonComponent {
  constructor(icon: string, label: string = '') {
    super();
    this.icon(icon);
    if (label !== '') {
      this.label(label);
    }
  }

  /** 替换按钮图标；重复调用会覆盖旧内容。 */
  icon(markup: string): this {
    this.element.innerHTML = markup;
    return this;
  }

  /** 设置可访问名称；传空字符串会移除 aria-label 和 title。 */
  label(value: string): this {
    if (value === '') {
      this.element.removeAttribute('aria-label');
      this.element.removeAttribute('title');
    } else {
      this.element.setAttribute('aria-label', value);
      this.element.title = value;
    }
    return this;
  }
}

export function IconButton(
  icon: string,
  label: string = '',
): IconButtonComponent {
  const button = new IconButtonComponent(icon, label);
  registerChild(button);
  return button;
}
