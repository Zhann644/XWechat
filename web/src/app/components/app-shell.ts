import { ColumnComponent, Row } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import type { UiStore } from '../store/ui-store.js';
import type { SettingsStore } from '../store/settings-store.js';
import type { PanelId } from '../model/index.js';
import {
  AccountPanel,
  type AccountPanelComponent,
} from './account-panel.js';
import {
  AppRail,
  type AppRailComponent,
} from './app-rail.js';
import {
  DrawerBackdrop,
  type DrawerBackdropComponent,
} from './drawer-backdrop.js';
import {
  GroupPanel,
  type GroupPanelComponent,
} from './group-panel.js';
import {
  ModuleHost,
  type ModuleHostComponent,
} from './module-host.js';
import {
  SettingsPanel,
  type SettingsPanelComponent,
} from './settings-panel.js';

/**
 * 应用外壳：窄导航 + 模块宿主 + 账号/设置/群信息弹层。
 * 导航、弹层和抽屉由 UiStore 驱动；数据、认证、连接由 ChatStore 驱动。
 */
export class AppShellComponent extends ColumnComponent {
  readonly store: ChatStore;
  readonly #ui: UiStore;
  readonly #rail: AppRailComponent;
  readonly #moduleHost: ModuleHostComponent;
  readonly #settingsPanel: SettingsPanelComponent;
  readonly #accountPanel: AccountPanelComponent;
  readonly #groupPanel: GroupPanelComponent;
  readonly #backdrop: DrawerBackdropComponent;
  readonly #unsubscribers: Array<() => void> = [];

  #openPanel: PanelId = 'none';

  constructor(
    store: ChatStore,
    ui: UiStore,
    settings: SettingsStore,
  ) {
    super();
    this.store = store;
    this.#ui = ui;
    this.className('xw-app').attr('data-testid', 'app');

    let rail!: AppRailComponent;
    let moduleHost!: ModuleHostComponent;
    let settingsPanel!: SettingsPanelComponent;
    let accountPanel!: AccountPanelComponent;
    let groupPanel!: GroupPanelComponent;
    let backdrop!: DrawerBackdropComponent;

    this.buildChildren(() => {
      const main = Row({ space: 0 }, () => {
        backdrop = DrawerBackdrop();
        rail = AppRail();
        moduleHost = ModuleHost(store, ui);
      });
      main
        .className('xw-main')
        .attr('data-testid', 'workspace')
        .style('align-items', 'stretch');

      settingsPanel = SettingsPanel(store, settings);
      accountPanel = AccountPanel(store);
      groupPanel = GroupPanel(store, ui);
    });

    this.#rail = rail;
    this.#moduleHost = moduleHost;
    this.#settingsPanel = settingsPanel;
    this.#accountPanel = accountPanel;
    this.#groupPanel = groupPanel;
    this.#backdrop = backdrop;

    rail
      .onChats(() => {
        if (ui.activeModule.value === 'chats') {
          ui.setSidebarOpen(!ui.sidebarOpen.value);
        } else {
          ui.setModule('chats');
          ui.setSidebarOpen(false);
        }
      })
      .onContacts(() => {
        ui.setModule('contacts');
        ui.setSidebarOpen(false);
      })
      .onPlugins(() => {
        ui.setModule('plugins');
        ui.setSidebarOpen(false);
      })
      .onSettings(() => {
        ui.togglePanel('settings');
      })
      .onAccount(() => {
        ui.togglePanel('account');
      });

    moduleHost.onConversationSelect(() => {
      ui.setModule('chats');
      ui.setSidebarOpen(false);
    });
    moduleHost.onNewGroup(() => {
      void this.handleNewGroup();
    });
    moduleHost.onGroupInfo(() => {
      if (store.activeConversation !== null) {
        ui.setGroupTab('overview');
        ui.openPanel('group');
      }
    });

    backdrop.onClose(() => {
      ui.setSidebarOpen(false);
    });
    settingsPanel.onClose(() => {
      ui.closePanel();
    });
    accountPanel.onClose(() => {
      ui.closePanel();
    });
    groupPanel.onClose(() => {
      ui.closePanel();
    });

    this.#unsubscribers.push(
      ui.activeModule.subscribe((module) => {
        this.#rail.setActive(module);
        if (module !== 'chats') {
          ui.setSidebarOpen(false);
        }
      }),
      ui.sidebarOpen.subscribe((open) => {
        this.toggleClass('is-sidebar-open', open);
        this.#backdrop.setOpen(open);
      }),
      ui.panel.subscribe((panel) => {
        this.syncPanel(panel);
      }),
      settings.density.subscribe((density) => {
        this.toggleClass('xw-compact', density === 'compact');
      }),
    );

    this.#rail.setActive(ui.activeModule.value);
    this.toggleClass(
      'xw-compact',
      settings.density.value === 'compact',
    );
    this.syncPanel(ui.panel.value);

    this.listen(document, 'keydown', (event) => {
      if ((event as KeyboardEvent).key !== 'Escape') {
        return;
      }
      if (this.#ui.panel.value !== 'none') {
        this.#ui.closePanel();
      } else if (this.#ui.sidebarOpen.value) {
        this.#ui.setSidebarOpen(false);
      }
    });
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
  }

  private syncPanel(panel: PanelId): void {
    const previous = this.#openPanel;
    if (previous === panel) {
      return;
    }

    if (previous === 'settings') {
      this.#rail.focusSettingsButton();
      this.#settingsPanel.setOpen(false);
      this.#rail.setSettingsExpanded(false);
    } else if (previous === 'account') {
      this.#rail.focusAccountButton();
      this.#accountPanel.setOpen(false);
      this.#rail.setAccountExpanded(false);
    } else if (previous === 'group') {
      this.#moduleHost.focusGroupInfo();
      this.#groupPanel.setOpen(false);
    }

    this.#openPanel = panel;

    if (panel === 'settings') {
      this.#settingsPanel.setOpen(true);
      this.#rail.setSettingsExpanded(true);
      this.#settingsPanel.focusCloseButton();
    } else if (panel === 'account') {
      this.#accountPanel.setOpen(true);
      this.#rail.setAccountExpanded(true);
      this.#accountPanel.focusCloseButton();
    } else if (panel === 'group') {
      this.#groupPanel.setOpen(true);
      this.#groupPanel.focusCloseButton();
    }
  }

  private async handleNewGroup(): Promise<void> {
    if (!this.store.canWrite) {
      this.#ui.openPanel('account');
      return;
    }
    this.#ui.setModule('chats');
    this.#ui.setSidebarOpen(false);
    const group = await this.store.createGroup();
    if (group !== null) {
      this.#moduleHost.focusComposer();
    }
  }
}

export function AppShell(
  store: ChatStore,
  ui: UiStore,
  settings: SettingsStore,
): AppShellComponent {
  const app = new AppShellComponent(store, ui, settings);
  registerChild(app);
  return app;
}
