import {
  Button,
  Column,
  ColumnComponent,
  FontWeight,
  Input,
  InputComponent,
  Row,
  Signal,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { AuthStatus } from '../model/index.js';
import type { ChatStore } from '../store.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';

type AuthMode = 'login' | 'register';

function authTitle(status: AuthStatus, name: string | null): string {
  switch (status) {
    case 'booting':
      return '正在初始化…';
    case 'signed-out':
      return '未登录';
    case 'guest':
      return '游客模式';
    case 'signing-in':
      return '登录中…';
    case 'registering':
      return '注册中…';
    case 'signed-in':
      return name ?? '已登录';
    case 'error':
      return '账号状态异常';
  }
}

function authDescription(store: ChatStore): string {
  const state = store.auth.value;
  if (state.status === 'guest') {
    return '游客可以浏览会话；登录后才能发消息、创建群聊和邀请成员。';
  }
  if (state.status === 'signed-out') {
    return '登录后可以发消息、创建群聊和管理群成员。';
  }
  if (state.status === 'signed-in') {
    return '已登录，可以使用完整功能。';
  }
  if (state.status === 'error') {
    return '请检查邮箱和密码后重试。';
  }
  return '请稍候…';
}

/** 账号弹窗：游客态显示登录/注册表单，已登录态显示身份与退出。 */
export class AccountPanelComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #closeButton: AppIconButtonComponent;
  readonly #emailInput: InputComponent;
  readonly #passwordInput: InputComponent;
  readonly #displayNameInput: InputComponent;
  readonly #mode = new Signal<AuthMode>('login');
  readonly #formError = new Signal<string | null>(null);
  readonly #unsubscribers: Array<() => void> = [];
  #onClose: (() => void) | null = null;
  #open = false;
  #lastStatus: AuthStatus | null = null;

  constructor(store: ChatStore) {
    super();
    this.#store = store;
    this.className('xw-account-overlay is-hidden')
      .attr('data-testid', 'account-panel')
      .attr('role', 'dialog')
      .attr('aria-modal', 'true')
      .attr('aria-label', '账号')
      .attr('aria-hidden', 'true')
      .attr('inert', '')
      .style('display', 'none');

    this.on('click', (event) => {
      if (event.target === this.element) {
        this.#onClose?.();
      }
    });

    let closeButton!: AppIconButtonComponent;
    let form!: ColumnComponent;
    let displayNameField!: ColumnComponent;
    let emailInput!: InputComponent;
    let passwordInput!: InputComponent;
    let displayNameInput!: InputComponent;
    let loginModeButton!: ReturnType<typeof Button>;
    let registerModeButton!: ReturnType<typeof Button>;
    let submitButton!: ReturnType<typeof Button>;
    let guestButton!: ReturnType<typeof Button>;
    let logoutButton!: ReturnType<typeof Button>;
    let actions!: ReturnType<typeof Row>;

    this.buildChildren(() => {
      const dialog = Column({ space: 0 }, () => {
        const head = Row({ space: 8 }, () => {
          Text('账号')
            .fontSize(14)
            .fontWeight(FontWeight.SemiBold)
            .className('xw-account-title');

          closeButton = AppIconButton('close', '关闭账号');
          closeButton.onClick(() => {
            this.#onClose?.();
          });
        });
        head.className('xw-account-head');

        const profile = Row({ space: 12 }, () => {
          const avatar = Row({ space: 0 }, () => {
            Text(() => store.auth.value.session?.initials ?? '?');
          });
          avatar.className('xw-account-avatar');

          const info = Column({ space: 4 }, () => {
            Text(() => {
              const state = store.auth.value;
              return authTitle(
                state.status,
                state.session?.displayName ?? null,
              );
            }).className('xw-account-name');

            Text(() => authDescription(store)).className(
              'xw-account-desc',
            );
          });
          info.className('xw-account-info');
        });
        profile.className('xw-account-profile');

        form = Column({ space: 12 }, () => {
          const modes = Row({ space: 4 }, () => {
            loginModeButton = Button('登录');
            loginModeButton
              .className('xw-auth-mode')
              .attr('data-testid', 'account-mode-login');
            loginModeButton.onClick(() => {
              this.setMode('login');
            });

            registerModeButton = Button('注册');
            registerModeButton
              .className('xw-auth-mode')
              .attr('data-testid', 'account-mode-register');
            registerModeButton.onClick(() => {
              this.setMode('register');
            });
          });
          modes.className('xw-auth-modes');

          displayNameField = Column({ space: 6 }, () => {
            this.fieldLabel('昵称');
            displayNameInput = Input({
              placeholder: '你的昵称',
            });
            displayNameInput
              .className('xw-auth-input')
              .attr('data-testid', 'account-display-name')
              .attr('aria-label', '昵称')
              .attr('autocomplete', 'nickname');
            this.bindEnter(displayNameInput);
          });
          displayNameField.className('xw-field');

          const emailField = Column({ space: 6 }, () => {
            this.fieldLabel('邮箱');
            emailInput = Input({
              placeholder: 'you@example.com',
              type: 'email',
            });
            emailInput
              .className('xw-auth-input')
              .attr('data-testid', 'account-email')
              .attr('aria-label', '邮箱')
              .attr('autocomplete', 'email');
            this.bindEnter(emailInput);
          });
          emailField.className('xw-field');

          const passwordField = Column({ space: 6 }, () => {
            this.fieldLabel('密码');
            passwordInput = Input({
              placeholder: '至少 6 位',
              type: 'password',
            });
            passwordInput
              .className('xw-auth-input')
              .attr('data-testid', 'account-password')
              .attr('aria-label', '密码')
              .attr('autocomplete', 'current-password');
            this.bindEnter(passwordInput);
          });
          passwordField.className('xw-field');

          Text(
            () =>
              this.#formError.value ??
              store.auth.value.error ??
              '',
          )
            .className('xw-auth-error')
            .attr('data-testid', 'account-error')
            .attr('role', 'alert')
            .attr('aria-live', 'assertive');

          submitButton = Button('登录');
          submitButton
            .className('xw-account-primary xw-auth-submit')
            .attr('data-testid', 'account-submit');
          submitButton.onClick(() => {
            void this.submitForm();
          });
        });
        form.className('xw-auth-form');

        actions = Row({ space: 8 }, () => {
          guestButton = Button('以游客身份浏览');
          guestButton
            .className('xw-account-secondary')
            .attr('data-testid', 'account-guest');
          guestButton.onClick(() => {
            void store.enterGuest();
          });

          logoutButton = Button('退出登录');
          logoutButton
            .className('xw-account-secondary')
            .attr('data-testid', 'account-logout');
          logoutButton.onClick(() => {
            void store.logout();
          });
        });
        actions.className('xw-account-actions');
      });
      dialog.className('xw-account-dialog');
    });

    this.#closeButton = closeButton;
    this.#emailInput = emailInput;
    this.#passwordInput = passwordInput;
    this.#displayNameInput = displayNameInput;

    const sync = (): void => {
      const status = store.auth.value.status;
      const signedIn = status === 'signed-in';
      const busy = status === 'signing-in' || status === 'registering';
      const disabled = busy || status === 'booting';
      const mode = this.#mode.value;

      form.style('display', signedIn ? 'none' : 'flex');
      displayNameField.style(
        'display',
        mode === 'register' && !signedIn ? 'flex' : 'none',
      );
      loginModeButton.toggleClass('is-active', mode === 'login');
      registerModeButton.toggleClass('is-active', mode === 'register');
      loginModeButton.attr(
        'aria-pressed',
        String(mode === 'login'),
      );
      registerModeButton.attr(
        'aria-pressed',
        String(mode === 'register'),
      );

      submitButton.buttonElement.textContent = busy
        ? status === 'signing-in'
          ? '登录中…'
          : '注册中…'
        : mode === 'login'
          ? '登录'
          : '创建账号';
      submitButton.buttonElement.disabled = disabled;
      emailInput.inputElement.disabled = disabled;
      passwordInput.inputElement.disabled = disabled;
      displayNameInput.inputElement.disabled = disabled;

      guestButton.style(
        'display',
        status === 'signed-out' ? 'inline-flex' : 'none',
      );
      logoutButton.style(
        'display',
        signedIn ? 'inline-flex' : 'none',
      );
      actions.style(
        'display',
        status === 'signed-in' || status === 'signed-out'
          ? 'flex'
          : 'none',
      );

      guestButton.buttonElement.disabled = busy;
      logoutButton.buttonElement.disabled = busy;

      const previousStatus = this.#lastStatus;
      this.#lastStatus = status;
      if (this.#open && previousStatus !== status) {
        if (signedIn) {
          logoutButton.buttonElement.focus();
        } else if (previousStatus === 'signed-in') {
          emailInput.inputElement.focus();
        }
      }
    };

    this.#unsubscribers.push(
      store.auth.subscribe(sync),
      this.#mode.subscribe(sync),
    );
    sync();
  }

  onClose(listener: () => void): this {
    this.#onClose = listener;
    return this;
  }

  focusCloseButton(): void {
    this.#closeButton.buttonElement.focus();
  }

  setOpen(open: boolean): void {
    this.#open = open;
    if (!open) {
      const active = document.activeElement;
      if (active !== null && this.element.contains(active)) {
        (active as HTMLElement).blur();
      }
    }

    this.toggleClass('is-hidden', !open)
      .style('display', open ? 'flex' : 'none')
      .attr('aria-hidden', String(!open));

    if (open) {
      this.element.removeAttribute('inert');
    } else {
      this.element.setAttribute('inert', '');
    }
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
  }

  private setMode(mode: AuthMode): void {
    this.#mode.value = mode;
    this.#formError.value = null;
    this.#store.clearAuthError();
  }

  private bindEnter(input: InputComponent): void {
    input.on('keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Enter') {
        event.preventDefault();
        void this.submitForm();
      }
    });
  }

  private async submitForm(): Promise<void> {
    const status = this.#store.auth.value.status;
    if (status === 'signing-in' || status === 'registering') {
      return;
    }

    const mode = this.#mode.value;
    const email = this.#emailInput.value.trim();
    const password = this.#passwordInput.value;
    const displayName = this.#displayNameInput.value.trim();

    if (email === '') {
      this.#formError.value = '请填写邮箱。';
      return;
    }
    if (!email.includes('@')) {
      this.#formError.value = '请输入有效的邮箱地址。';
      return;
    }
    if (password.length < 6) {
      this.#formError.value = '密码至少 6 位。';
      return;
    }
    if (mode === 'register' && displayName === '') {
      this.#formError.value = '请填写昵称。';
      return;
    }

    this.#formError.value = null;
    if (mode === 'login') {
      await this.#store.login({ email, password });
    } else {
      await this.#store.register({
        displayName,
        email,
        password,
      });
    }

    if (this.#store.auth.value.status === 'signed-in') {
      this.#passwordInput.value = '';
    }
  }

  private fieldLabel(label: string): void {
    Text(label).className('xw-field-label');
  }
}

export function AccountPanel(store: ChatStore): AccountPanelComponent {
  const panel = new AccountPanelComponent(store);
  registerChild(panel);
  return panel;
}
