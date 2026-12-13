import { TextComponent, type TextContent } from '../../index.js';
import { registerChild } from '../../component.js';

/** 会话未读数徽标。 */
export class BadgeComponent extends TextComponent {
  constructor(content: TextContent) {
    super(content);
    this.className('xw-unread-badge').style('display', 'inline-flex');
  }
}

export function Badge(content: TextContent): BadgeComponent {
  const badge = new BadgeComponent(content);
  registerChild(badge);
  return badge;
}
