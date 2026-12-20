import { Row } from '@/core/index.js';
import { ChatContent } from '@/app/components/chat-content/index.js';
import { ChatList } from '@/app/components/chat-list/index.js';
import { Sidebar } from '@/app/components/sidebar/index.js';
import type { ChatState } from '@/app/state.js';

export function AppShell(state: ChatState) {
  return Row(Sidebar(), ChatList(state), ChatContent(state))
    .alignItems('stretch')
    .min_width(0)
    .min_height(0)
    .overflow('hidden')
    .background('var(--xw-bg)')
    .width('100%')
    .height('100%');
}
