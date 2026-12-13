import { Button, Column, Input, Text } from '../../../core/index.js';
import { registerStyle } from '../../../core/style.js';
import {
  DialogHeader,
  ModalFrame,
  type ModalFrameComponent,
} from '../../ui/primitives.js';

registerStyle('join-group', `
  .xw-join-body { gap: 12px; padding: 18px 20px 20px; }
  .xw-join-desc { color: var(--xw-text-faint); font-size: 11px; line-height: 1.6; }
  .xw-join-field { gap: 5px; }
  .xw-join-label { color: var(--xw-text-muted); font-size: 10.5px; }
  .xw-join-input { height: 34px; padding: 0 10px; border-radius: 9px; font-size: 12px; letter-spacing: .03em; }
  .xw-join-submit { height: 34px; margin-top: 2px; border-radius: 9px; background: var(--xw-primary); color: var(--xw-primary-text); font-size: 12px; font-weight: 600; }
  .xw-join-status { min-height: 16px; color: var(--xw-text-faint); font-size: 10.5px; line-height: 1.5; }
  .xw-join-status.is-error { color: var(--xw-danger); }
`);

export class JoinGroupModalComponent {
  readonly frame: ModalFrameComponent;
  readonly #input: ReturnType<typeof Input>;
  readonly #status: ReturnType<typeof Text>;
  #onClose: (() => void) | null = null;

  constructor() {
    this.frame = ModalFrame({ label: '加入群聊', testId: 'join-group-modal', size: 'md' });
    let header!: ReturnType<typeof DialogHeader>;
    let input!: ReturnType<typeof Input>;
    let status!: ReturnType<typeof Text>;
    this.frame.append(() => {
      header = DialogHeader({ title: '加入群聊', subtitle: '输入群邀请码', closeLabel: '关闭加入群聊', onClose: () => this.close() });
      const body = Column({ space: 12 }, () => {
        Text('输入邀请码后提交加入申请。邀请码由群管理员创建。').className('xw-join-desc');
        const field = Column({ space: 5 }, () => {
          Text('邀请码').className('xw-join-label');
          input = Input({ placeholder: '例如 XW-DES-7K2Q' });
          input.className('xw-join-input').attr('aria-label', '邀请码');
          status = Text(''); status.className('xw-join-status').attr('role', 'status');
          const submit = Button('提交加入申请');
          submit.className('xw-join-submit');
          submit.onClick(() => this.submit());
        });
        field.className('xw-join-field');
      });
      body.className('xw-join-body');
    });
    this.#input = input;
    this.#status = status;
    this.frame.setCloseButton(header.closeButton);
  }

  setOpen(open: boolean): void {
    this.frame.setOpen(open);
    if (open) {
      this.#input.value = '';
      this.#status.text('');
      this.#status.toggleClass('is-error', false);
      this.#input.inputElement.focus();
    }
  }
  focusCloseButton(): void { this.frame.focusCloseButton(); }
  onClose(listener: () => void): this { this.#onClose = listener; this.frame.onClose(() => this.close()); return this; }
  get element(): HTMLElement { return this.frame.element; }
  mount(target: HTMLElement): this { this.frame.mount(target); return this; }
  dispose(): void { this.frame.dispose(); }

  private close(): void { this.#onClose?.(); }
  private submit(): void {
    const code = this.#input.value.trim();
    if (code === '') {
      this.#status.text('请输入邀请码。').toggleClass('is-error', true);
      return;
    }
    this.#status.text('加入申请已提交，等待群管理员处理。').toggleClass('is-error', false);
  }
}

export function JoinGroupModal(): JoinGroupModalComponent {
  return new JoinGroupModalComponent();
}
