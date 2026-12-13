/**
 * 第一版界面的本地 mock 数据。
 *
 * 这里刻意只定义纯数据结构和工厂函数，不依赖 DOM 或 Signal；
 * 后续接入 Gateway 时可以保留类型，把 createInitialConversations()
 * 替换成真实会话快照，把发送消息交给 gateway 层。
 */

/** 一条聊天消息。 */
export interface ChatMessage {
  readonly id: string;
  readonly authorId: string;
  readonly authorName: string;
  /** 头像里显示的短文本。 */
  readonly initials: string;
  readonly text: string;
  readonly time: string;
  /** 是否由当前用户发送。 */
  readonly mine: boolean;
}

/** 一个会话（群聊）。 */
export interface Conversation {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly members: number;
  readonly time: string;
  readonly unread: number;
  readonly messages: readonly ChatMessage[];
}

function message(
  id: string,
  authorId: string,
  authorName: string,
  initials: string,
  text: string,
  time: string,
  mine = false,
): ChatMessage {
  return { id, authorId, authorName, initials, text, time, mine };
}

/** 生成一份全新的初始会话；每次调用都返回独立对象，避免测试之间串数据。 */
export function createInitialConversations(): Conversation[] {
  return [
    {
      id: 'design',
      name: 'XWechat 设计群',
      initials: 'XW',
      members: 6,
      time: '10:24',
      unread: 0,
      messages: [
        message(
          'design-1',
          'lin',
          '林一',
          '林',
          '新的界面壳我看了，方向没问题。',
          '09:42',
        ),
        message(
          'design-2',
          'me',
          '我',
          '我',
          '好，我今天先把会话栏和聊天区搭起来。',
          '09:45',
          true,
        ),
        message(
          'design-3',
          'chen',
          '陈夏',
          '陈',
          '空状态记得留一点呼吸感，别放太多元素。',
          '10:12',
        ),
        message(
          'design-4',
          'lin',
          '林一',
          '林',
          '收到，晚点一起过一遍窄屏效果。',
          '10:24',
        ),
      ],
    },
    {
      id: 'web',
      name: 'Web 重写小组',
      initials: 'WR',
      members: 4,
      time: '昨天',
      unread: 2,
      messages: [
        message(
          'web-1',
          'zhou',
          '周远',
          '周',
          '元件层保持现在的 builder 写法就够了。',
          '16:08',
        ),
        message(
          'web-2',
          'me',
          '我',
          '我',
          '我把页面壳也接上去，先跑通交互。',
          '16:20',
          true,
        ),
        message(
          'web-3',
          'zhou',
          '周远',
          '周',
          '好，记得不要引入前端框架。',
          '16:24',
        ),
      ],
    },
    {
      id: 'weekend',
      name: '周末爬山',
      initials: '山',
      members: 9,
      time: '周一',
      unread: 0,
      messages: [],
    },
    {
      id: 'release',
      name: '发布协调',
      initials: '发',
      members: 3,
      time: '周一',
      unread: 1,
      messages: [
        message(
          'release-1',
          'su',
          '苏禾',
          '苏',
          '今晚的构建先别提交，等 UI 第一版合并。',
          '11:32',
        ),
        message(
          'release-2',
          'me',
          '我',
          '我',
          '收到，web/ 的改动我会单独确认。',
          '11:36',
          true,
        ),
      ],
    },
    {
      id: 'tea',
      name: '下午茶拼单',
      initials: '茶',
      members: 7,
      time: '上周',
      unread: 0,
      messages: [
        message(
          'tea-1',
          'yu',
          '余可',
          '余',
          '楼下新开的店有人想试试吗？',
          '15:02',
        ),
      ],
    },
  ];
}

/** 创建“新建群”产生的空会话。 */
export function createGroupConversation(sequence: number): Conversation {
  return {
    id: `group-${sequence}`,
    name: sequence === 1 ? '未命名群聊' : `未命名群聊 ${sequence}`,
    initials: '新',
    members: 1,
    time: '刚刚',
    unread: 0,
    messages: [],
  };
}

function formatTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** 创建当前用户发出的消息。 */
export function createOutgoingMessage(
  text: string,
  sequence: number,
  now: Date = new Date(),
): ChatMessage {
  return message(
    `me-${sequence}`,
    'me',
    '我',
    '我',
    text,
    formatTime(now),
    true,
  );
}
