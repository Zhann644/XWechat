/**
 * 第一版界面的本地 mock 数据。
 *
 * 只提供纯 fixture，不依赖 DOM、Signal 或 gateway。真正的异步行为由
 * MockChatGateway 模拟；UI 和 store 只消费领域类型。
 */

import type {
  ChatMessage,
  ConversationSummary,
} from './model/index.js';

export interface MockSeed {
  readonly conversations: readonly ConversationSummary[];
  readonly messagesByConversation: Readonly<
    Record<string, readonly ChatMessage[]>
  >;
}

function message(
  conversationId: string,
  id: string,
  authorId: string,
  authorName: string,
  initials: string,
  text: string,
  time: string,
  mine = false,
  seq = 0,
): ChatMessage {
  return {
    id,
    conversationId,
    authorId,
    authorName,
    initials,
    text,
    time,
    mine,
    status: 'sent',
    ...(seq > 0 ? { seq } : {}),
  };
}

/** 生成一份全新的 mock 会话/消息快照。 */
export function createMockSeed(): MockSeed {
  const conversations: ConversationSummary[] = [
    {
      id: 'design',
      name: 'XWechat 设计群',
      initials: 'XW',
      memberCount: 6,
      unreadCount: 0,
      preview: '收到，晚点一起过一遍窄屏效果。',
      time: '10:24',
    },
    {
      id: 'web',
      name: 'Web 重写小组',
      initials: 'WR',
      memberCount: 4,
      unreadCount: 2,
      preview: '好，记得不要引入前端框架。',
      time: '昨天',
    },
    {
      id: 'weekend',
      name: '周末爬山',
      initials: '山',
      memberCount: 9,
      unreadCount: 0,
      preview: '还没有消息',
      time: '周一',
    },
    {
      id: 'release',
      name: '发布协调',
      initials: '发',
      memberCount: 3,
      unreadCount: 1,
      preview: '我：收到，web/ 的改动我会单独确认。',
      time: '周一',
    },
    {
      id: 'tea',
      name: '下午茶拼单',
      initials: '茶',
      memberCount: 7,
      unreadCount: 0,
      preview: '楼下新开的店有人想试试吗？',
      time: '上周',
    },
  ];

  const messagesByConversation: Record<string, ChatMessage[]> = {
    design: [
      message(
        'design',
        'design-1',
        'lin',
        '林一',
        '林',
        '新的界面壳我看了，方向没问题。',
        '09:42',
        false,
        1,
      ),
      message(
        'design',
        'design-2',
        'me',
        '我',
        '我',
        '好，我今天先把会话栏和聊天区搭起来。',
        '09:45',
        true,
        2,
      ),
      message(
        'design',
        'design-3',
        'chen',
        '陈夏',
        '陈',
        '空状态记得留一点呼吸感，别放太多元素。',
        '10:12',
        false,
        3,
      ),
      message(
        'design',
        'design-4',
        'lin',
        '林一',
        '林',
        '收到，晚点一起过一遍窄屏效果。',
        '10:24',
        false,
        4,
      ),
    ],
    web: [
      message(
        'web',
        'web-1',
        'zhou',
        '周远',
        '周',
        '元件层保持现在的 builder 写法就够了。',
        '昨天 16:08',
        false,
        1,
      ),
      message(
        'web',
        'web-2',
        'me',
        '我',
        '我',
        '我把页面壳也接上去，先跑通交互。',
        '昨天 16:20',
        true,
        2,
      ),
      message(
        'web',
        'web-3',
        'zhou',
        '周远',
        '周',
        '好，记得不要引入前端框架。',
        '昨天 16:24',
        false,
        3,
      ),
    ],
    weekend: [],
    release: [
      message(
        'release',
        'release-1',
        'su',
        '苏禾',
        '苏',
        '今晚的构建先别提交，等 UI 第一版合并。',
        '周一 11:32',
        false,
        1,
      ),
      message(
        'release',
        'release-2',
        'me',
        '我',
        '我',
        '收到，web/ 的改动我会单独确认。',
        '周一 11:36',
        true,
        2,
      ),
    ],
    tea: [
      message(
        'tea',
        'tea-1',
        'yu',
        '余可',
        '余',
        '楼下新开的店有人想试试吗？',
        '上周 15:02',
        false,
        1,
      ),
    ],
  };

  return { conversations, messagesByConversation };
}

/** 创建“新建群”产生的空会话摘要。 */
export function createGroupSummary(
  sequence: number,
  now: Date = new Date(),
): ConversationSummary {
  return {
    id: `group-${sequence}`,
    name: sequence === 1 ? '未命名群聊' : `未命名群聊 ${sequence}`,
    initials: '新',
    memberCount: 1,
    unreadCount: 0,
    preview: '还没有消息',
    time: formatTime(now),
  };
}

function formatTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** 创建当前用户发出的消息。 */
export function createOutgoingMessage(
  conversationId: string,
  text: string,
  sequence: number,
  now: Date = new Date(),
): ChatMessage {
  return message(
    conversationId,
    `me-${sequence}`,
    'me',
    '我',
    '我',
    text,
    formatTime(now),
    true,
    sequence,
  );
}
