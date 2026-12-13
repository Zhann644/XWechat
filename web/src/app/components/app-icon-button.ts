import { IconButtonComponent } from '../../index.js';
import { registerChild } from '../../component.js';
import { iconSvg, type IconName } from '../icons.js';

/**
 * 应用图标按钮：在通用 IconButton 上补上应用图标表与 xw-icon-button 样式。
 * 继续沿用继承链：AppIconButton -> IconButton -> Button。
 */
export class AppIconButtonComponent extends IconButtonComponent {
  constructor(name: IconName, label: string) {
    super(iconSvg(name), label);
    this.className('xw-icon-button');
  }
}

export function AppIconButton(
  name: IconName,
  label: string,
): AppIconButtonComponent {
  const button = new AppIconButtonComponent(name, label);
  registerChild(button);
  return button;
}
