import { Column } from '@/core/index.js';
import { SidebarIcon } from './sidebar-icon.js';

export function SidebarNav() {
  return Column(
    SidebarIcon('message', '聊天').variant('selected'),
    SidebarIcon('users', '通讯录'),
    SidebarIcon('plugin', '插件'),
  )
    .gap(8)
    .alignItems('center');
}
