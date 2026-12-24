import {
  Column,
  IconButton,
  Modal,
  RowComponent,
  Text,
  type ModalComponent,
} from '@/core/index.js';
import { Avatar } from '@/app/components/avatar.js';
import { GroupSettings } from '@/app/components/group-settings.js';
import type { ChatState } from '@/app/state.js';

export class ChatHeaderComponent extends RowComponent {
  readonly #state: ChatState;
  readonly #id: string;
  #modal: ModalComponent | undefined;

  constructor(state: ChatState, id: string) {
    super();
    this.#state = state;
    this.#id = id;
    this.flex('0 0 64px')
      .height(64)
      .gap(10)
      .padding('0 20px')
      .borderBottom('1px solid var(--xw-border)');

    const title = Text(
      () => state.conversationById(id)?.name ?? '选择一个会话',
    )
      .color('var(--xw-text)')
      .fontSize(14)
      .fontWeight(600);
    title.attr('data-testid', 'chat-title');

    const subtitle = Text(() => {
      const conversation = state.conversationById(id);
      if (conversation === undefined) return '';
      const visibility =
        conversation.visibility === 'public' ? '公开群' : '私密群';
      const identifier =
        conversation.gxid === ''
          ? `GID ${conversation.id}`
          : `GXID ${conversation.gxid}`;
      return `${visibility} · ${identifier} · ${conversation.memberCount} 位成员`;
    })
      .color('var(--xw-text-faint)')
      .fontSize(10.5);

    const heading = Column(title, subtitle)
      .grow(1)
      .min_width(0)
      .gap(2);
    const settings = IconButton('menu', '群聊设置')
      .size(36)
      .iconSize(20)
      .attr('data-testid', 'chat-group-settings');
    settings.onClick(() => {
      this.openSettings();
    });

    this.addChild(
      Avatar(() => state.conversationById(id)?.initials ?? '?'),
    );
    this.addChild(heading);
    this.addChild(settings);
  }

  protected override onUnmount(): void {
    this.disposeModal();
  }

  protected override onDispose(): void {
    this.disposeModal();
  }

  private openSettings(): void {
    this.#modal?.dispose();
    this.#modal = Modal(
      GroupSettings(this.#state, this.#id, () => {
        this.#modal?.close();
      }),
    )
      .panelWidth(820)
      .panelHeight(640);
  }

  private disposeModal(): void {
    this.#modal?.dispose();
    this.#modal = undefined;
  }
}

export function ChatHeader(
  state: ChatState,
  id: string,
): ChatHeaderComponent {
  return new ChatHeaderComponent(state, id);
}
