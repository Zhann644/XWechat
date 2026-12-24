import { Text, type TextComponent } from '@/core/index.js';

export function Avatar(
  initials: string | (() => string),
  small = false,
): TextComponent {
  const avatar = Text(initials)
    .display('inline-flex')
    .alignItems('center')
    .justifyContent('center')
    .width(36)
    .height(36)
    .border('1px solid var(--xw-border)')
    .borderRadius('50%')
    .background('var(--xw-elevated)')
    .color('var(--xw-text)')
    .fontSize(11)
    .fontWeight(600);

  if (small) avatar.width(28).height(28).fontSize(10);
  return avatar;
}
