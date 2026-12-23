import {
  ColumnComponent,
  Modal,
  type ModalComponent,
} from '@/core/index.js';
import { Settings } from '@/app/components/settings.js';
import { Login } from '@/app/components/login.js';
import { SidebarIcon } from './sidebar-icon.js';

export class SidebarFooterComponent extends ColumnComponent {
  #modal: ModalComponent | undefined;

  constructor() {
    super();
    const settings = SidebarIcon('settings', '设置');
    settings.onClick(() => {
      this.#modal?.dispose();
      this.#modal = Modal(Settings());
    });

    this.addChild(settings);
    const user = SidebarIcon('user', '用户');
    user.onClick(() => {
      this.#modal?.dispose();
      const login = Login().onDone(() => this.#modal?.close());
      this.#modal = Modal(login)
        .panelWidth(680)
        .panelHeight(520)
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

export function SidebarFooter(): SidebarFooterComponent {
  return new SidebarFooterComponent();
}
