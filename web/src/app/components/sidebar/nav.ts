import { Column, IconButton } from '@/core/index.js';

export function SidebarNav() {
  return Column(
    IconButton('message', '聊天').variant('primary').size(40).iconSize(20),
    IconButton('users', '通讯录').size(40).iconSize(20),
    IconButton('folder', '文件').size(40).iconSize(20),
  )
    .gap(8)
    .alignItems('center');
}
