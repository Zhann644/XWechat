import {
  ColumnComponent,
  Modal,
  type ModalComponent,
} from '@/core/index.js';
import { Settings } from '@/app/components/settings.js';
import { Login } from '@/app/components/login.js';
import { Profile } from '@/app/components/profile.js';
import type { AuthService } from '@/app/backend/auth.js';
import { SidebarIcon } from './sidebar-icon.js';

export class SidebarFooterComponent extends ColumnComponent {
  readonly #auth: AuthService | undefined;
  #modal: ModalComponent | undefined;

  constructor(auth?: AuthService) {
    super();
    this.#auth = auth;
    const settings = SidebarIcon('settings', '设置');
    settings.onClick(() => {
      this.#modal?.dispose();
      this.#modal = Modal(Settings());
    });

    this.addChild(settings);
    const user = SidebarIcon(
      'user',
      this.#auth === undefined ? '登录' : '个人主页',
    );
    user.onClick(() => {
      this.#modal?.dispose();
      if (this.#auth !== undefined) {
        this.#modal = Modal(Profile(this.#auth))
          .panelWidth(440)
          .panelHeight(520);
        return;
      }
      const login = Login(this.#auth).onDone(() => this.#modal?.close());
      this.#modal = Modal(login)
        .panelWidth(680)
        .panelHeight(560)
        .contentPadding(0)
        .showClose(false);
    });
    this.addChild(user);
    this.gap(8).alignItems('center');
  }

  protected override onUnmount(): void {
    this.disposeModal();
  }

  protected override onDispose(): void {
    this.disposeModal();
  }

  private disposeModal(): void {
    this.#modal?.dispose();
    this.#modal = undefined;
  }
}

export function SidebarFooter(auth?: AuthService): SidebarFooterComponent {
  return new SidebarFooterComponent(auth);
}
