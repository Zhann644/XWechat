import { Column } from '@/core/index.js';
import { SidebarIcon } from './sidebar-icon.js';

export function SidebarFooter() {
  return Column(SidebarIcon('settings', '设置'), SidebarIcon('user', '用户'))
    .gap(8)
    .alignItems('center');
}
