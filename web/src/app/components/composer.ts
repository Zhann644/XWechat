import {
  Row,
  RowComponent,
  Signal,
  TextArea,
  type TextAreaComponent,
} from '../../index.js';
import { registerChild } from '../../component.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';

/** 与 styles.ts 中的 .xw-composer-input 保持一致。 */
export const COMPOSER_MIN_HEIGHT = 44;
export const COMPOSER_MAX_HEIGHT = 160;

/** 输入区：多行输入、内嵌圆形发送按钮和 Enter 发送都在元件内部。 */
export class ComposerComponent extends RowComponent {
  readonly #draft: Signal<string>;
  readonly #input: TextAreaComponent;
  readonly #sendButton: AppIconButtonComponent;
  readonly #unsubscribe: () => void;
  #onSend: ((text: string) => void) | null = null;
  #blockedReason: string | null = null;

  constructor() {
    super({ space: 0 });
    this.className('xw-composer').attr('data-testid', 'composer');

    let input!: TextAreaComponent;
    let sendButton!: AppIconButtonComponent;
    this.buildChildren(() => {
      const field = Row({ space: 0 }, () => {
        const box = Row({ space: 0 }, () => {
          input = TextArea({ placeholder: '输入消息', rows: 1 });
          input
            .className('xw-composer-input')
            .attr('data-testid', 'composer-input')
            .attr('aria-label', '输入消息');
        });
        box.className('xw-composer-box');

        sendButton = AppIconButton('arrow-up', '发送');
        sendButton
          .className('xw-send-button')
          .attr('data-testid', 'send-button');
        sendButton.buttonElement.disabled = true;
      });
      field.className('xw-composer-field');
    });

    this.#input = input;
    this.#sendButton = sendButton;
    this.#draft = new Signal('');
    this.#unsubscribe = this.#draft.subscribe(() => {
      this.syncSendButton();
    });

    input.onInput(() => {
      this.#draft.value = input.value;
      this.resizeInput();
    });
    input.on('keydown', (event) => {
      if (
        event.key === 'Enter' &&
        !event.shiftKey &&
        !event.isComposing
      ) {
        event.preventDefault();
        this.sendDraft();
      }
    });
    sendButton.onClick(() => {
      this.sendDraft();
    });
    this.syncSendButton();
  }

  /** 添加发送监听；重复调用会替换上一个监听。 */
  onSend(listener: (text: string) => void): this {
    this.#onSend = listener;
    return this;
  }

  /** 禁用输入并显示原因；传 null 恢复。 */
  setBlockedReason(reason: string | null): this {
    if (this.#blockedReason === reason) {
      return this;
    }
    this.#blockedReason = reason;
    this.toggleClass('is-disabled', reason !== null);
    this.#input.textAreaElement.disabled = reason !== null;
    this.#input.placeholder(reason ?? '输入消息');
    this.syncSendButton();
    return this;
  }

  focus(): void {
    if (this.#blockedReason === null) {
      this.#input.textAreaElement.focus();
    }
  }

  protected override onMount(): void {
    this.resizeInput();
  }

  protected override onDispose(): void {
    this.#unsubscribe();
  }

  private resizeInput(): void {
    const element = this.#input.textAreaElement;
    element.style.height = 'auto';
    // scrollHeight 不含上下边框，补 1px 边框后再与最大高度比较。
    const contentHeight = element.scrollHeight + 2;
    element.style.height = `${Math.min(
      Math.max(contentHeight, COMPOSER_MIN_HEIGHT),
      COMPOSER_MAX_HEIGHT,
    )}px`;
    element.style.overflowY =
      contentHeight > COMPOSER_MAX_HEIGHT ? 'auto' : 'hidden';
  }

  private syncSendButton(): void {
    this.#sendButton.buttonElement.disabled =
      this.#blockedReason !== null || this.#draft.value.trim() === '';
  }

  private sendDraft(): void {
    if (this.#blockedReason !== null) {
      return;
    }
    const text = this.#input.value.trim();
    if (text === '' || this.#onSend === null) {
      return;
    }
    this.#onSend(text);
    this.#input.value = '';
    this.#draft.value = '';
    this.syncSendButton();
    this.resizeInput();
    this.focus();
  }
}

export function Composer(): ComposerComponent {
  const composer = new ComposerComponent();
  registerChild(composer);
  return composer;
}
