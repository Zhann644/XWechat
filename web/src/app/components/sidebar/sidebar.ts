import { Column, Empty } from '@/core/index.js';
import { SidebarFooter } from '@/app/components/sidebar/footer.js';
import { SidebarLogo } from '@/app/components/sidebar/logo.js';
import { SidebarNav } from '@/app/components/sidebar/nav.js';

export function Sidebar() {
  return Column(
    SidebarLogo(),
    SidebarNav(),
    Empty(),
    SidebarFooter(),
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
