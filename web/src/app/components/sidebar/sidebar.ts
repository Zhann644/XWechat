import { Column, Empty, type ColumnComponent } from '@/core/index.js';
import { SidebarFooter } from '@/app/components/sidebar/footer.js';
import { SidebarLogo } from '@/app/components/sidebar/logo.js';
import { SidebarNav } from '@/app/components/sidebar/nav.js';
import { ChatListComponent } from '@/app/components/chat-list/chat-list.js';
import type { AuthService } from '@/app/backend/auth.js';

export function Sidebar(
  chatlist: ChatListComponent,
  auth?: AuthService,
): ColumnComponent {
  return Column(
    SidebarLogo(),
    SidebarNav(chatlist),
    Empty(),
    SidebarFooter(auth),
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
