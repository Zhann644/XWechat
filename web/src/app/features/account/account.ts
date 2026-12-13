import {
  Button,
  Column,
  ColumnComponent,
  Input,
  Row,
  Text,
  TextComponent,
  type InputComponent,
} from '../../../core/index.js';
import { registerStyle } from '../../../core/style.js';
import type { SessionStore } from '../../stores/session.js';
import {
  Avatar,
  DialogHeader,
  ModalFrame,
  type ModalFrameComponent,
} from '../../ui/primitives.js';

registerStyle('account', `
  .xw-account-body { padding: 18px 20px 20px; }
  .xw-account-profile { gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--xw-border); }
  .xw-account-avatar { width: 44px; height: 44px; }
  .xw-account-name { color: var(--xw-text); font-size: 14px; font-weight: 600; }
  .xw-account-desc { color: var(--xw-text-faint); font-size: 11px; line-height: 1.55; }
  .xw-account-form { gap: 10px; padding-top: 16px; }
  .xw-account-modes { gap: 4px; }
  .xw-account-mode { height: 28px; padding: 0 10px; border: 1px solid transparent; border-radius: 8px; color: var(--xw-text-faint); font-size: 11px; }
  .xw-account-mode.is-active { border-color: var(--xw-border); background: var(--xw-active); color: var(--xw-text); }
  .xw-account-field { gap: 5px; }
  .xw-account-label { color: var(--xw-text-muted); font-size: 10.5px; }
  .xw-account-input { height: 34px; padding: 0 10px; border-radius: 9px; font-size: 12px; }
  .xw-account-error { color: var(--xw-danger); font-size: 11px; min-height: 15px; }
  .xw-account-submit { height: 34px; margin-top: 2px; border-radius: 9px; background: var(--xw-primary); color: var(--xw-primary-text); font-size: 12px; font-weight: 600; }
  .xw-account-guest { height: 30px; color: var(--xw-text-muted); font-size: 11px; }
  .xw-account-guest:hover { color: var(--xw-text); }
`);

export class AccountModalComponent {
  readonly frame: ModalFrameComponent;
  readonly #session: SessionStore;
  readonly #nameField: ColumnComponent;
  readonly #form: ColumnComponent;
  readonly #error: TextComponent;
  #mode: 'login' | 'register' = 'login';
  #onClose: (() => void) | null = null;

  constructor(session: SessionStore) {
    this.#session = session;
    this.#error = Text('');
    this.#error.className('xw-account-error').attr('role', 'alert');
    this.frame = ModalFrame({ label: '账号', testId: 'account-modal', size: 'md' });
    let header!: ReturnType<typeof DialogHeader>;
    let form!: ColumnComponent;
    let nameField!: ColumnComponent;
    let email!: InputComponent;
    let password!: InputComponent;
    let displayName!: InputComponent;
    let logout!: ReturnType<typeof Button>;
    let loginMode!: ReturnType<typeof Button>;
    let registerMode!: ReturnType<typeof Button>;
    let submit!: ReturnType<typeof Button>;
    let guest!: ReturnType<typeof Button>;

    this.frame.append(() => {
      header = DialogHeader({ title: '账号', subtitle: '登录后解锁发送、建群和角色管理', closeLabel: '关闭账号', onClose: () => this.close() });
      const body = Column({ space: 0 }, () => {
        const profile = Row({ space: 12 }, () => {
          Avatar(() => session.auth.value.session?.initials ?? '?', 'lg').className('xw-account-avatar');
          const info = Column({ space: 3 }, () => {
            Text(() => {
              const auth = session.auth.value;
              return auth.status === 'guest' ? '游客模式' : auth.status === 'signed-in' ? auth.session?.displayName ?? '已登录' : auth.status === 'signed-out' ? '未登录' : auth.status === 'error' ? '账号状态异常' : '正在处理…';
            }).className('xw-account-name');
            Text(() => {
              const auth = session.auth.value;
              if (auth.status === 'guest') return '可以浏览会话；登录后才能发送消息和创建群聊。';
              if (auth.status === 'signed-in') return '已登录，可以使用完整功能。';
              if (auth.status === 'error') return auth.error ?? '请重新登录。';
              return '登录或注册后开始使用。';
            }).className('xw-account-desc');
          });
          info.className('xw-account-info');
        });
        profile.className('xw-account-profile');

        form = Column({ space: 10 }, () => {
          const modes = Row({ space: 4 }, () => {
            loginMode = Button('登录'); loginMode.className('xw-account-mode'); loginMode.onClick(() => this.setMode('login'));
            registerMode = Button('注册'); registerMode.className('xw-account-mode'); registerMode.onClick(() => this.setMode('register'));
          });
          modes.className('xw-account-modes');

          nameField = Column({ space: 5 }, () => {
            Text('昵称').className('xw-account-label');
            displayName = Input({ placeholder: '你的昵称' }); displayName.className('xw-account-input').attr('aria-label', '昵称');
          });
          nameField.className('xw-account-field');

          const emailField = Column({ space: 5 }, () => {
            Text('邮箱').className('xw-account-label');
            email = Input({ placeholder: 'you@example.com', type: 'email' }); email.className('xw-account-input').attr('aria-label', '邮箱');
          });
          emailField.className('xw-account-field');

          const passwordField = Column({ space: 5 }, () => {
            Text('密码').className('xw-account-label');
            password = Input({ placeholder: '至少 6 位', type: 'password' }); password.className('xw-account-input').attr('aria-label', '密码');
          });
          passwordField.className('xw-account-field');

          this.#error.className('xw-account-error').attr('role', 'alert');
          submit = Button('登录'); submit.className('xw-account-submit'); submit.onClick(() => { void this.submit(email, password, displayName); });
          guest = Button('以游客身份浏览'); guest.className('xw-account-guest'); guest.onClick(() => { void session.enterGuest(); });
        });
        form.className('xw-account-form');

        logout = Button('退出登录'); logout.className('xw-account-guest'); logout.onClick(() => { void session.logout(); });
      });
      body.className('xw-account-body');
    });

    this.#nameField = nameField;
    this.#form = form;
    this.frame.setCloseButton(header.closeButton);
    this.#form.addChild(this.#error);
    const sync = (): void => {
      const status = session.auth.value.status;
      const signedIn = status === 'signed-in';
      this.#form.toggleClass('is-hidden', signedIn);
      this.#nameField.toggleClass('is-hidden', this.#mode !== 'register' || signedIn);
      loginMode.toggleClass('is-active', this.#mode === 'login');
      registerMode.toggleClass('is-active', this.#mode === 'register');
      submit.buttonElement.textContent = this.#mode === 'login' ? '登录' : '创建账号';
      submit.buttonElement.disabled = status === 'signing-in' || status === 'registering';
      email.inputElement.disabled = submit.buttonElement.disabled;
      password.inputElement.disabled = submit.buttonElement.disabled;
      displayName.inputElement.disabled = submit.buttonElement.disabled;
      guest.style('display', status === 'signed-out' ? 'inline-flex' : 'none');
      logout.style('display', signedIn ? 'inline-flex' : 'none');
    };
    session.auth.subscribe(sync);
    sync();
    this.setMode('login');
  }

  setOpen(open: boolean): void { this.frame.setOpen(open); if (open) this.frame.focusCloseButton(); }
  focusCloseButton(): void { this.frame.focusCloseButton(); }
  onClose(listener: () => void): this { this.#onClose = listener; this.frame.onClose(() => this.close()); return this; }
  get element(): HTMLElement { return this.frame.element; }
  mount(target: HTMLElement): this { this.frame.mount(target); return this; }
  dispose(): void { this.frame.dispose(); }

  private close(): void { this.#onClose?.(); }
  private setMode(mode: 'login' | 'register'): void {
    this.#mode = mode;
    this.#session.clearAuthError();
    this.#nameField.toggleClass('is-hidden', mode !== 'register');
    this.#form.className(mode === 'login' ? 'is-login' : 'is-register');
    this.#error.text('');
    this.frame.focusCloseButton();
  }
  private async submit(email: InputComponent, password: InputComponent, displayName: InputComponent): Promise<void> {
    this.#error.text('');
    const value = email.value.trim();
    if (!value.includes('@')) { this.#error.text('请输入有效的邮箱地址。'); return; }
    if (password.value.length < 6) { this.#error.text('密码至少 6 位。'); return; }
    if (this.#mode === 'register' && displayName.value.trim() === '') { this.#error.text('请填写昵称。'); return; }
    if (this.#mode === 'login') await this.#session.login({ email: value, password: password.value });
    else await this.#session.register({ displayName: displayName.value.trim(), email: value, password: password.value });
    if (this.#session.auth.value.status === 'error') this.#error.text(this.#session.auth.value.error ?? '操作失败。');
  }
}
export function AccountModal(session: SessionStore): AccountModalComponent {
  return new AccountModalComponent(session);
}
