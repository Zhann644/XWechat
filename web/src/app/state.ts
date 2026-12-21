import { Signal } from '@/core/index.js';

export interface Conversation {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly memberCount: number;
  readonly preview: string;
  readonly time: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly author: string;
  readonly initials: string;
  readonly text: string;
  readonly mine: boolean;
  readonly time: string;
}

const INITIAL_CONVERSATIONS: readonly Conversation[] = [
  {
    id: 'design',
    name: 'XWechat 设计群',
    initials: 'XW',
    memberCount: 6,
    preview: '收到，晚点一起过一遍窄屏效果。',
    time: '10:24',
  },
  {
    id: 'web',
    name: 'Web 重写小组',
    initials: 'WR',
    memberCount: 4,
    preview: '好，记得不要引入前端框架。',
    time: '昨天',
  },
  {
    id: 'weekend',
    name: '周末爬山',
    initials: '山',
    memberCount: 9,
    preview: '还没有消息',
    time: '周一',
  },
  {
    id: 'release',
    name: '发布协调',
    initials: '发',
    memberCount: 3,
    preview: '我：收到，web/ 的改动我会单独确认。',
    time: '周一',
  },
  {
    id: 'tea',
    name: '下午茶拼单',
    initials: '茶',
    memberCount: 7,
    preview: '楼下新开的店有人想试试吗？',
    time: '上周',
  },
];

const INITIAL_MESSAGES: Readonly<Record<string, readonly ChatMessage[]>> = {
  design: [
    { id: 'd1', author: '林一', initials: '林', text: '新的界面壳我看了，方向没问题。', mine: false, time: '09:42' },
    { id: 'd2', author: '我', initials: '我', text: '好，我今天先把侧栏和会话列表搭起来。', mine: true, time: '09:45' },
    { id: 'd3', author: '陈夏', initials: '陈', text: '空状态记得留一点呼吸感，别放太多元素。', mine: false, time: '10:12' },
    { id: 'd4', author: '林一', initials: '林', text: '收到，晚点一起过一遍窄屏效果。', mine: false, time: '10:24' },
  ],
  web: [
    { id: 'w1', author: '周远', initials: '周', text: '元件层保持现有的链式写法就够了。', mine: false, time: '昨天 16:08' },
    { id: 'w2', author: '我', initials: '我', text: '我把页面壳接上去，先跑通交互。', mine: true, time: '昨天 16:20' },
    { id: 'w3', author: '周远', initials: '周', text: '好，记得不要引入前端框架。', mine: false, time: '昨天 16:24' },
  ],
  weekend: [],
  release: [
    { id: 'r1', author: '苏禾', initials: '苏', text: '今晚的构建先别提交，等 UI 第一版完成。', mine: false, time: '周一 11:32' },
    { id: 'r2', author: '我', initials: '我', text: '收到，web/ 的改动我会单独确认。', mine: true, time: '周一 11:36' },
  ],
  tea: [
    { id: 't1', author: '余可', initials: '余', text: '楼下新开的店有人想试试吗？', mine: false, time: '上周 15:02' },
  ],
};

export class ChatState {
  readonly conversations = new Signal<readonly Conversation[]>(
    INITIAL_CONVERSATIONS,
  );
  readonly activeId = new Signal('design');
  readonly messages = new Signal<
    Readonly<Record<string, readonly ChatMessage[]>>
  >(INITIAL_MESSAGES);
  readonly query = new Signal('');
  #sequence = 0;

  get activeConversation(): Conversation | undefined {
    return this.conversationById(this.activeId.value);
  }

  conversationById(id: string): Conversation | undefined {
    return this.conversations.value.find((item) => item.id === id);
  }

  get visibleConversations(): readonly Conversation[] {
    const query = this.query.value.trim().toLowerCase();
    if (query === '') return this.conversations.value;
    return this.conversations.value.filter((item) =>
      [item.name, item.preview].some((value) =>
        value.toLowerCase().includes(query),
      ),
    );
  }

  select(id: string): void {
    if (this.conversations.value.some((item) => item.id === id))
      this.activeId.value = id;
  }

  send(text: string): void {
    const content = text.trim();
    const conversation = this.activeConversation;
    if (content === '' || conversation === undefined) return;

    this.#sequence += 1;
    const message: ChatMessage = {
      id: `m-${this.#sequence}`,
      author: '我',
      initials: '我',
      text: content,
      mine: true,
      time: this.now(),
    };
    const current = this.messages.value[conversation.id] ?? [];
    this.messages.value = {
      ...this.messages.value,
      [conversation.id]: [...current, message],
    };
    this.conversations.value = this.conversations.value.map((item) =>
      item.id === conversation.id
        ? { ...item, preview: `我：${content}`, time: message.time }
        : item,
    );
  }

  private now(): string {
    const date = new Date();
    return `${String(date.getHours()).padStart(2, '0')}:${String(
      date.getMinutes(),
    ).padStart(2, '0')}`;
  }
}
