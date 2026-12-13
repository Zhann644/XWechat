import { Component, registerChild } from '../../component.js';
import { iconSvg, type IconName } from '../icons.js';

/** 只负责把图标 SVG 渲染成一个元件，不暴露 innerHTML 给业务层。 */
export class IconComponent extends Component {
  constructor(name: IconName, size: number = 18) {
    super('span');
    this.className('xw-icon').attr('aria-hidden', 'true');
    this.element.innerHTML = iconSvg(name, size);
  }
}

export function Icon(name: IconName, size: number = 18): IconComponent {
  const icon = new IconComponent(name, size);
  registerChild(icon);
  return icon;
}
