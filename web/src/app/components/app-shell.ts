import { Row, type RowComponent } from '@/core/index.js';
import { ChatContent } from '@/app/components/chat-content/chat-content.js';
import { ChatList } from '@/app/components/chat-list/chat-list.js';
import { Sidebar } from '@/app/components/sidebar/index.js';
import type { ChatState } from '@/app/state.js';

export function AppShell(state: ChatState): RowComponent {
  const chatcontent = ChatContent(state);
  const chatlist = ChatList(state, chatcontent);

  return Row(Sidebar(chatlist, state.auth), chatlist, chatcontent)
    .alignItems('stretch')
    .min_width(0)
    .min_height(0)
    .overflow('hidden')
    .background('var(--xw-bg)')
    .width('100%')
    .height('100%');
}
