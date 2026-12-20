import { Column, Modal } from '@/core/index.js';
import { Settings } from '@/app/components/settings.js';
import { SidebarIcon } from './sidebar-icon.js';

export function SidebarFooter() {
  const settings = SidebarIcon('settings', '设置');
  settings.onClick(() => {
    Modal(Settings());
  });

  return Column(settings, SidebarIcon('user', '用户'))
    .gap(8)
    .alignItems('center');
}
