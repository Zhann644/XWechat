import { Column, IconButton } from '@/core/index.js';

export function SidebarFooter() {
  return Column(IconButton('settings', '设置').size(40).iconSize(20))
    .gap(8)
    .alignItems('center');
}
