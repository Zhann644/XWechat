import {
  IconButton,
  RowComponent,
  TextArea,
} from '@/core/index.js';
import type { ChatState } from '@/app/state.js';

export class ComposerComponent extends RowComponent {
  constructor(state: ChatState) {
    super();
    this.shrink(0).gap(8).padding('12px 18px 16px');

    const input = TextArea()
      .placeholder('输入消息')
      .rows(1)
      .grow(1)
      .shrink(1)
      .basis(0)
      .min_height(36)
      .max_height(120)
      .padding('8px 10px')
      .borderRadius(10)
      .fontSize(12.5)
      .lineHeight(1.5);
    input.attr('data-testid', 'composer-input');

    const send = () => {
      state.send(input.value);
      input.value = '';
    };

    const sendButton = IconButton('send', '发送')
      .variant('primary')
      .size(34)
      .iconSize(16)
      .attr('data-testid', 'composer-send');
    sendButton.onClick(send);

    input.on('keydown', (event) => {
      const key = event as KeyboardEvent;
      if (key.key === 'Enter' && !key.shiftKey) {
        event.preventDefault();
        send();
      }
    });

    this.addChild(input);
    this.addChild(sendButton);
  }
}

export function Composer(state: ChatState): ComposerComponent {
  return new ComposerComponent(state);
}
