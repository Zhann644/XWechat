import { Text, type TextComponent } from '@/core/index.js';

export function SidebarLogo(): TextComponent {
  return Text('XW')
    .display('inline-flex')
    .alignItems('center')
    .justifyContent('center')
    .width(34)
    .height(34)
    .borderRadius(11)
    .background('var(--xw-primary)')
    .color('var(--xw-primary-text)')
    .fontSize(11)
    .fontWeight(700);
}
