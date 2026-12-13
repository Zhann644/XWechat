import { Component, registerChild } from '../component.js';

/** 文本元件：默认渲染为 span，支持通过 text() 更新内容。 */
export class TextComponent extends Component {
  constructor(content: string | number = '') {
    super('span');
    this.element.style.display = 'inline-block';
    this.element.textContent = String(content);
  }

  /** 更新文本内容并返回 this，便于继续链式修饰。 */
  text(content: string | number): this {
    this.element.textContent = String(content);
    return this;
  }
}

export function Text(content: string | number = ''): TextComponent {
  const text = new TextComponent(content);
  registerChild(text);
  return text;
}
