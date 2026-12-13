import { ColumnComponent, Row } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import { ChatPanel, type ChatPanelComponent } from './chat-panel.js';
import {
  DrawerBackdrop,
  type DrawerBackdropComponent,
} from './drawer-backdrop.js';
import {
  SettingsPanel,
  type SettingsPanelComponent,
} from './settings-panel.js';
import { Sidebar, type SidebarComponent } from './sidebar.js';
import { TopBar, type TopBarComponent } from './top-bar.js';

/**
 * 应用外壳：只组装元件和跨区域状态（设置浮层、窄屏抽屉）。
 * 不再在这里写 HTML、CSS class 或渲染消息/会话列表。
 */
export class AppShellComponent extends ColumnComponent {
  readonly store: ChatStore;
  readonly #topbar: TopBarComponent;
  readonly #sidebar: SidebarComponent;
  readonly #chatPanel: ChatPanelComponent;
  readonly #settingsPanel: SettingsPanelComponent;
  readonly #backdrop: DrawerBackdropComponent;

  #settingsOpen = false;
  #drawerOpen = false;

  constructor(store: ChatStore) {
    super();
    this.store = store;
    this.className('xw-app').attr('data-testid', 'app');

    let topbar!: TopBarComponent;
    let sidebar!: SidebarComponent;
    let chatPanel!: ChatPanelComponent;
    let settingsPanel!: SettingsPanelComponent;
    let backdrop!: DrawerBackdropComponent;

    this.buildChildren(() => {
      topbar = TopBar(store);

      const workspace = Row({ space: 0 }, () => {
        backdrop = DrawerBackdrop();
        sidebar = Sidebar(store);
        chatPanel = ChatPanel(store);
      });
      workspace
        .className('xw-workspace')
        .attr('data-testid', 'workspace')
        .style('align-items', 'stretch');

      settingsPanel = SettingsPanel(store);
    });

    this.#topbar = topbar;
    this.#sidebar = sidebar;
    this.#chatPanel = chatPanel;
    this.#settingsPanel = settingsPanel;
    this.#backdrop = backdrop;

    topbar
      .onMenu(() => {
        this.setDrawerOpen(!this.#drawerOpen);
      })
      .onSettings(() => {
        this.setSettingsOpen(!this.#settingsOpen);
      });

    sidebar.onConversationSelect(() => {
      this.setDrawerOpen(false);
    });

    sidebar.onNewGroup(() => {
      this.handleNewGroup();
    });

    backdrop.onClose(() => {
      this.setDrawerOpen(false);
    });

    settingsPanel.onClose(() => {
      this.setSettingsOpen(false);
    });

    this.listen(document, 'keydown', (event) => {
      if ((event as KeyboardEvent).key !== 'Escape') {
        return;
      }
      if (this.#settingsOpen) {
        this.setSettingsOpen(false);
      }
      if (this.#drawerOpen) {
        this.setDrawerOpen(false);
      }
    });
  }

  setSettingsOpen(open: boolean): void {
    if (this.#settingsOpen === open) {
      return;
    }
    this.#settingsOpen = open;

    if (open) {
      this.#settingsPanel.setOpen(true);
      this.#topbar.setSettingsExpanded(true);
      this.#settingsPanel.focusCloseButton();
    } else {
      // 先把焦点移出 aria-hidden/inert 的弹窗，再隐藏它。
      this.#topbar.focusSettingsButton();
      this.#settingsPanel.setOpen(false);
      this.#topbar.setSettingsExpanded(false);
    }
  }

  setDrawerOpen(open: boolean): void {
    this.#drawerOpen = open;
    this.toggleClass('is-sidebar-open', open);
    this.#backdrop.setOpen(open);
    this.#topbar.setMenuExpanded(open);
  }

  private handleNewGroup(): void {
    this.#sidebar.clearSearch();
    this.store.createGroup();
    this.setDrawerOpen(false);
    this.#chatPanel.focusComposer();
  }
}

export function AppShell(store: ChatStore): AppShellComponent {
  const app = new AppShellComponent(store);
  registerChild(app);
  return app;
}
