import { Column, Empty, IconButton, Text } from '@/core/index.js';

export function Sidebar() {
  const logo = Text('XW')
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

  return Column(
    logo,
    IconButton('message', '聊天').variant('primary').size(40).iconSize(20),
    IconButton('users', '通讯录').size(40).iconSize(20),
    IconButton('folder', '文件').size(40).iconSize(20),
    Empty(),
    IconButton('settings', '设置').size(40).iconSize(20),
  )
    .width(56)
    .flex('0 0 56px')
    .height('100%')
    .alignItems('center')
    .gap(8)
    .padding('12px 0')
    .borderRight('1px solid var(--xw-border)')
    .background('var(--xw-panel)');
}
