import { Column, IconButton, RowComponent, TextArea } from '@/core/index.js';
import type { ChatState } from '@/app/state.js';

export class ComposerComponent extends RowComponent {
  constructor(state: ChatState) {
    super();
    this.shrink(0).padding('12px 18px 16px');

    const input = TextArea()
      .placeholder('输入消息')
      .rows(1)
      .min_height(36)
      .max_height(120)
      .padding('8px 46px 8px 14px')
      .border('0')
      .background('transparent')
      .fontSize(12.5)
      .lineHeight(1.5)
      .scrollbar();
    input.attr('data-testid', 'composer-input');

    const resize = () => {
      input.height('auto');
      const next = Math.min(input.element.scrollHeight, 120);
      input.height(Math.max(next, 36));
      input.overflowY(input.element.scrollHeight > 120 ? 'auto' : 'hidden');
    };
    input.height(36).overflowY('hidden');
    input.onInput(resize);

    const send = () => {
      state.send(input.value);
      input.value = '';
      input.height(36).overflowY('hidden');
    };

    const sendButton = IconButton('arrow-up', '发送')
      .variant('primary')
      .size(30)
      .iconSize(16)
      .borderRadius('50%')
      .position('absolute')
      .right(3)
      .bottom(3)
      .attr('data-testid', 'composer-send');
    sendButton.onClick(send);

    input.on('keydown', (event) => {
      const key = event as KeyboardEvent;
      if (key.key === 'Enter' && !key.shiftKey) {
        event.preventDefault();
        send();
      }
    });

    const box = Column(input, sendButton)
      .grow(1)
      .position('relative')
      .border('1px solid var(--xw-border-strong)')
      .borderRadius(18)
      .background('var(--xw-input)');
    box.attr('data-testid', 'composer-box');

    input.on('focus', () => {
      box.border('1px solid var(--xw-focus)');
    });
    input.on('blur', () => {
      box.border('1px solid var(--xw-border-strong)');
    });

    this.addChild(box);
  }
}

export function Composer(state: ChatState): ComposerComponent {
  return new ComposerComponent(state);
}
