import { RowComponent, Text, type TextContent } from '../../index.js';
import { registerChild } from '../../component.js';

export type AvatarSize = 'sm' | 'md' | 'lg';

/** 头像：短文本 + 尺寸变体，会话、消息、聊天标题复用。 */
export class AvatarComponent extends RowComponent {
  constructor(initials: TextContent, size: AvatarSize = 'md') {
    super({ space: 0 });
    this.className('xw-avatar').attr('aria-hidden', 'true');
    if (size === 'sm') {
      this.className('xw-avatar-sm');
    } else if (size === 'lg') {
      this.className('xw-avatar-lg');
    }
    this.buildChildren(() => {
      Text(initials);
    });
  }
}

export function Avatar(
  initials: TextContent,
  size: AvatarSize = 'md',
): AvatarComponent {
  const avatar = new AvatarComponent(initials, size);
  registerChild(avatar);
  return avatar;
}
