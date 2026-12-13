import {
  FontWeight,
  Row,
  RowComponent,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';
import { ConnectionStatus } from './connection-status.js';
import { Icon } from './icon.js';

/** 顶部栏：品牌、连接状态和设置。 */
export class TopBarComponent extends RowComponent {
  readonly menuButton: AppIconButtonComponent;
  readonly settingsButton: AppIconButtonComponent;

  #onMenu: (() => void) | null = null;
  #onSettings: (() => void) | null = null;

  constructor(store: ChatStore) {
    super({ space: 12 });
    this.className('xw-topbar')
      .attr('data-testid', 'topbar')
      .attr('role', 'banner');

    let menuButton!: AppIconButtonComponent;
    let settingsButton!: AppIconButtonComponent;

    this.buildChildren(() => {
      menuButton = AppIconButton('menu', '打开会话列表');
      menuButton
        .className('xw-menu-button')
        .attr('data-testid', 'menu-button')
        .attr('aria-expanded', 'false')
        .attr('aria-controls', 'xw-sidebar');
      menuButton.onClick(() => {
        this.#onMenu?.();
      });

      const brand = Row({ space: 10 }, () => {
        const mark = Row({ space: 0 }, () => {
          Icon('chat', 16);
        });
        mark.className('xw-brand-mark');

        Text('XWechat')
          .fontSize(15)
          .fontWeight(FontWeight.SemiBold)
          .className('xw-brand-name');

        ConnectionStatus(store);
      });
      brand.className('xw-brand').attr('data-testid', 'brand');

      const controls = Row({ space: 8 }, () => {
        settingsButton = AppIconButton('gear', '打开设置');
        settingsButton
          .attr('data-testid', 'settings-button')
          .attr('aria-haspopup', 'dialog')
          .attr('aria-expanded', 'false');
        settingsButton.onClick(() => {
          this.#onSettings?.();
        });
      });
      controls.className('xw-topbar-actions');
    });

    this.menuButton = menuButton;
    this.settingsButton = settingsButton;
  }

  /** 添加菜单按钮监听；重复调用会替换上一个监听。 */
  onMenu(listener: () => void): this {
    this.#onMenu = listener;
    return this;
  }

  /** 添加设置按钮监听；重复调用会替换上一个监听。 */
  onSettings(listener: () => void): this {
    this.#onSettings = listener;
    return this;
  }

  setMenuExpanded(open: boolean): void {
    this.menuButton.attr('aria-expanded', String(open));
  }

  setSettingsExpanded(open: boolean): void {
    this.settingsButton.attr('aria-expanded', String(open));
  }

  focusSettingsButton(): void {
    this.settingsButton.buttonElement.focus();
  }
}

export function TopBar(store: ChatStore): TopBarComponent {
  const topbar = new TopBarComponent(store);
  registerChild(topbar);
  return topbar;
}
