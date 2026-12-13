import {
  Button,
  Column,
  ColumnComponent,
  FontWeight,
  Row,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { AuthStatus } from '../model/index.js';
import type { ChatStore } from '../store.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';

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
    return state.error ?? '请重新登录。';
  }
  return '请稍候…';
}

/** 账号弹窗：展示游客/登录中/已登录等状态，并提供 mock 登录动作。 */
export class AccountPanelComponent extends ColumnComponent {
  readonly #closeButton: AppIconButtonComponent;
  readonly #unsubscribe: () => void;
  #onClose: (() => void) | null = null;

  constructor(store: ChatStore) {
    super();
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
    let loginButton!: ReturnType<typeof Button>;
    let registerButton!: ReturnType<typeof Button>;
    let guestButton!: ReturnType<typeof Button>;
    let logoutButton!: ReturnType<typeof Button>;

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

        const actions = Row({ space: 8 }, () => {
          loginButton = Button('登录');
          loginButton
            .className('xw-account-primary')
            .attr('data-testid', 'account-login');
          loginButton.onClick(() => {
            void store.login({
              email: 'demo@xwechat.local',
              password: 'demo',
            });
          });

          registerButton = Button('注册');
          registerButton
            .className('xw-account-secondary')
            .attr('data-testid', 'account-register');
          registerButton.onClick(() => {
            void store.register({
              displayName: '新用户',
              email: 'demo@xwechat.local',
              password: 'demo',
            });
          });

          guestButton = Button('游客浏览');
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

    const sync = (): void => {
      const status = store.auth.value.status;
      const busy = status === 'signing-in' || status === 'registering';
      loginButton.style(
        'display',
        status === 'signed-in' ? 'none' : 'inline-flex',
      );
      registerButton.style(
        'display',
        status === 'signed-in' ? 'none' : 'inline-flex',
      );
      guestButton.style(
        'display',
        status === 'signed-out' ? 'inline-flex' : 'none',
      );
      logoutButton.style(
        'display',
        status === 'signed-in' ? 'inline-flex' : 'none',
      );
      for (const button of [
        loginButton,
        registerButton,
        guestButton,
        logoutButton,
      ]) {
        button.buttonElement.disabled = busy;
      }
    };
    this.#unsubscribe = store.auth.subscribe(sync);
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
    this.#unsubscribe();
  }
}

export function AccountPanel(store: ChatStore): AccountPanelComponent {
  const panel = new AccountPanelComponent(store);
  registerChild(panel);
  return panel;
}
