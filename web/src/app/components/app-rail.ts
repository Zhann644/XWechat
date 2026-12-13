import { Column, ColumnComponent } from '../../index.js';
import { registerChild } from '../../component.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';

export type RailModule = 'chats' | 'contacts' | 'plugins';

/**
 * 最左侧窄导航栏：顶部是功能入口，底部是设置和账号。
 * 设置按钮用更大的尺寸和图标，账号按钮放在最下面。
 */
export class AppRailComponent extends ColumnComponent {
  readonly settingsButton: AppIconButtonComponent;
  readonly #accountButton: AppIconButtonComponent;
  readonly #chatsButton: AppIconButtonComponent;
  readonly #contactsButton: AppIconButtonComponent;
  readonly #pluginsButton: AppIconButtonComponent;

  #onChats: (() => void) | null = null;
  #onContacts: (() => void) | null = null;
  #onPlugins: (() => void) | null = null;
  #onSettings: (() => void) | null = null;
  #onAccount: (() => void) | null = null;

  constructor() {
    super();
    this.className('xw-rail')
      .attr('data-testid', 'rail')
      .attr('role', 'navigation')
      .attr('aria-label', '主导航');

    let chatsButton!: AppIconButtonComponent;
    let contactsButton!: AppIconButtonComponent;
    let pluginsButton!: AppIconButtonComponent;
    let settingsButton!: AppIconButtonComponent;
    let accountButton!: AppIconButtonComponent;

    this.buildChildren(() => {
      const top = Column({ space: 8 }, () => {
        chatsButton = AppIconButton('chat', '群聊');
        chatsButton
          .className('xw-rail-button is-active')
          .attr('data-testid', 'rail-chats')
          .attr('aria-pressed', 'true');
        chatsButton.onClick(() => {
          this.#onChats?.();
        });

        contactsButton = AppIconButton('users', '通讯录');
        contactsButton
          .className('xw-rail-button')
          .attr('data-testid', 'rail-contacts')
          .attr('aria-pressed', 'false');
        contactsButton.onClick(() => {
          this.#onContacts?.();
        });

        pluginsButton = AppIconButton('plugin', '插件');
        pluginsButton
          .className('xw-rail-button')
          .attr('data-testid', 'rail-plugins')
          .attr('aria-pressed', 'false');
        pluginsButton.onClick(() => {
          this.#onPlugins?.();
        });
      });
      top.className('xw-rail-top');

      const bottom = Column({ space: 8 }, () => {
        settingsButton = AppIconButton('gear', '设置', 20);
        settingsButton
          .className('xw-rail-button xw-rail-settings')
          .attr('data-testid', 'settings-button')
          .attr('aria-haspopup', 'dialog')
          .attr('aria-expanded', 'false');
        settingsButton.onClick(() => {
          this.#onSettings?.();
        });

        accountButton = AppIconButton('user', '账号');
        accountButton
          .className('xw-rail-button xw-rail-account')
          .attr('data-testid', 'rail-account')
          .attr('aria-haspopup', 'dialog')
          .attr('aria-expanded', 'false');
        accountButton.onClick(() => {
          this.#onAccount?.();
        });
      });
      bottom.className('xw-rail-bottom');
    });

    this.settingsButton = settingsButton;
    this.#accountButton = accountButton;
    this.#chatsButton = chatsButton;
    this.#contactsButton = contactsButton;
    this.#pluginsButton = pluginsButton;
  }

  onChats(listener: () => void): this {
    this.#onChats = listener;
    return this;
  }

  onContacts(listener: () => void): this {
    this.#onContacts = listener;
    return this;
  }

  onPlugins(listener: () => void): this {
    this.#onPlugins = listener;
    return this;
  }

  onSettings(listener: () => void): this {
    this.#onSettings = listener;
    return this;
  }

  onAccount(listener: () => void): this {
    this.#onAccount = listener;
    return this;
  }

  setActive(module: RailModule): this {
    const buttons: Record<RailModule, AppIconButtonComponent> = {
      chats: this.#chatsButton,
      contacts: this.#contactsButton,
      plugins: this.#pluginsButton,
    };
    for (const [name, button] of Object.entries(buttons)) {
      const active = name === module;
      button.toggleClass('is-active', active);
      button.attr('aria-pressed', String(active));
    }
    return this;
  }

  focusSettingsButton(): void {
    this.settingsButton.buttonElement.focus();
  }

  focusAccountButton(): void {
    this.#accountButton.buttonElement.focus();
  }

  setSettingsExpanded(open: boolean): void {
    this.settingsButton.attr('aria-expanded', String(open));
  }

  setAccountExpanded(open: boolean): void {
    this.#accountButton.attr('aria-expanded', String(open));
  }
}

export function AppRail(): AppRailComponent {
  const rail = new AppRailComponent();
  registerChild(rail);
  return rail;
}
