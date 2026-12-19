import {
  Column,
  ColumnComponent,
  Row,
  RowComponent,
} from '@/core/index.js';
import { registerChild } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';
import type { ModuleId, PanelId } from '@/app/model/index.js';
import type { AppController } from '@/app/controller.js';
import {
  EmptyState,
  IconButton,
  type EmptyStateComponent,
} from '@/app/ui/primitives.js';
import {
  ChatPanel,
  Sidebar,
  type ChatPanelComponent,
  type SidebarComponent,
} from '@/app/features/chat/chat.js';
import { JoinGroupModal, type JoinGroupModalComponent } from '@/app/features/chat/join-group.js';
import {
  AccountModal,
  type AccountModalComponent,
} from '@/app/features/account/account.js';
import {
  SettingsModal,
  type SettingsModalComponent,
} from '@/app/features/settings/settings.js';
import {
  GroupModal,
  type GroupModalComponent,
} from '@/app/features/group/group.js';

registerStyle('shell', `
  .xw-app { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden; }
  .xw-main { flex: 1 1 auto; min-width: 0; min-height: 0; align-items: stretch; }
  .xw-rail { width: 56px; flex: 0 0 56px; align-items: center; gap: 4px; padding: 10px 0; border-right: 1px solid var(--xw-border); background: var(--xw-panel); }
  .xw-rail-top, .xw-rail-bottom { width: 100%; align-items: center; gap: 4px; }
  .xw-rail-spacer { flex: 1 1 auto; }
  .xw-rail-button { width: 40px; height: 40px; border-radius: 11px; color: var(--xw-text-faint); }
  .xw-rail-button:hover { background: var(--xw-hover); color: var(--xw-text); }
  .xw-rail-button.is-active { background: var(--xw-active); color: var(--xw-text); }
  .xw-rail-settings { width: 42px; height: 42px; color: var(--xw-text-muted); }
  .xw-module-host { position: relative; display: flex; flex: 1 1 auto; min-width: 0; min-height: 0; }
  .xw-chat-layout { display: flex; flex: 1 1 auto; min-width: 0; min-height: 0; align-items: stretch; }
  .xw-placeholder { flex: 1 1 auto; min-height: 0; }
  .xw-drawer-backdrop { position: absolute; inset: 0; z-index: 12; display: none; background: var(--xw-overlay); }
  @media (max-width: 860px) {
    .xw-sidebar { position: absolute; top: 0; bottom: 0; left: 0; z-index: 20; width: min(300px, 84%); transform: translateX(-104%); transition: transform .2s var(--xw-ease); }
    .xw-app.is-sidebar-open .xw-sidebar { transform: none; }
    .xw-app.is-sidebar-open .xw-drawer-backdrop { display: block; }
    .xw-chat-header { padding: 0 16px; }
    .xw-messages { padding: 18px 16px 10px; }
    .xw-composer { padding: 12px; }
  }
`);

export interface RailCallbacks {
  readonly onModule: (module: ModuleId) => void;
  readonly onSettings: () => void;
  readonly onAccount: () => void;
}
export class AppRailComponent extends ColumnComponent {
  readonly #buttons = new Map<ModuleId, ReturnType<typeof IconButton>>();
  constructor(ui: AppController['ui'], callbacks: RailCallbacks) {
    super();
    this.className('xw-rail').attr('role', 'navigation').attr('aria-label', '主导航');
    let chats!: ReturnType<typeof IconButton>;
    let contacts!: ReturnType<typeof IconButton>;
    let plugins!: ReturnType<typeof IconButton>;
    this.buildChildren(() => {
      const top = Column({ space: 4 }, () => {
        chats = IconButton('chat', '群聊');
        chats.className('xw-rail-button').onClick(() => callbacks.onModule('chats'));
        contacts = IconButton('users', '通讯录');
        contacts.className('xw-rail-button').onClick(() => callbacks.onModule('contacts'));
        plugins = IconButton('plugin', '插件');
        plugins.className('xw-rail-button').onClick(() => callbacks.onModule('plugins'));
      });
      top.className('xw-rail-top');
      const spacer = Column({ space: 0 }); spacer.className('xw-rail-spacer');
      const bottom = Column({ space: 4 }, () => {
        IconButton('gear', '设置', 20).className('xw-rail-settings').onClick(() => callbacks.onSettings());
        IconButton('user', '账号').className('xw-rail-button').onClick(() => callbacks.onAccount());
      });
      bottom.className('xw-rail-bottom');
    });
    this.#buttons.set('chats', chats);
    this.#buttons.set('contacts', contacts);
    this.#buttons.set('plugins', plugins);
    ui.activeModule.subscribe((module) => this.setActive(module));
    this.setActive(ui.activeModule.value);
  }
  setActive(module: ModuleId): void {
    for (const [id, button] of this.#buttons) {
      button.toggleClass('is-active', id === module).attr('aria-pressed', String(id === module));
    }
  }
}
export function AppRail(ui: AppController['ui'], callbacks: RailCallbacks): AppRailComponent {
  const rail = new AppRailComponent(ui, callbacks);
  registerChild(rail);
  return rail;
}

export class ModuleHostComponent extends ColumnComponent {
  readonly #chats: RowComponent;
  readonly #contacts: EmptyStateComponent;
  readonly #plugins: EmptyStateComponent;
  constructor(controller: AppController, onGroupInfo: () => void) {
    super();
    this.className('xw-module-host');
    let chats!: RowComponent;
    let contacts!: EmptyStateComponent;
    let plugins!: EmptyStateComponent;
    let sidebar!: SidebarComponent;
    let chatPanel!: ChatPanelComponent;
    this.buildChildren(() => {
      chats = Row({ space: 0 }, () => {
        sidebar = Sidebar(controller.chat);
        chatPanel = ChatPanel(controller.session, controller.chat, onGroupInfo);
      });
      chats.className('xw-chat-layout');
      contacts = EmptyState({ icon: 'users', title: '通讯录', description: '联系人列表会显示在这里。' });
      contacts.className('xw-placeholder');
      plugins = EmptyState({ icon: 'plugin', title: '插件', description: '插件列表会显示在这里。' });
      plugins.className('xw-placeholder');
    });
    sidebar.onNewGroup(() => {
      if (!controller.session.canWrite) {
        controller.ui.openPanel('account');
        return;
      }
      void controller.chat.createGroup('新群聊').then((group) => {
        if (group !== null) chatPanel.focusComposer();
      });
    });
    sidebar.onJoinGroup(() => controller.ui.openPanel('join'));
    this.#chats = chats;
    this.#contacts = contacts;
    this.#plugins = plugins;
    const sync = (module: ModuleId): void => {
      this.#chats.toggleClass('is-hidden', module !== 'chats');
      this.#contacts.toggleClass('is-hidden', module !== 'contacts');
      this.#plugins.toggleClass('is-hidden', module !== 'plugins');
    };
    controller.ui.activeModule.subscribe(sync);
    sync(controller.ui.activeModule.value);
  }
}
export function ModuleHost(controller: AppController, onGroupInfo: () => void): ModuleHostComponent {
  const host = new ModuleHostComponent(controller, onGroupInfo);
  registerChild(host);
  return host;
}

registerStyle('module-hidden', `.is-hidden { display: none; } .xw-drawer-backdrop { }`);

export class AppShellComponent extends ColumnComponent {
  readonly controller: AppController;
  readonly #backdrop: RowComponent;
  readonly #account: AccountModalComponent;
  readonly #settings: SettingsModalComponent;
  readonly #group: GroupModalComponent;
  readonly #join: JoinGroupModalComponent;
  readonly #unsubscribers: Array<() => void> = [];
  #openPanel: PanelId = 'none';
  constructor(controller: AppController) {
    super();
    this.controller = controller;
    this.className('xw-app');
    let backdrop!: RowComponent;
    this.buildChildren(() => {
      const main = Row({ space: 0 }, () => {
        backdrop = Row({ space: 0 });
        backdrop.className('xw-drawer-backdrop');
        AppRail(controller.ui, {
          onModule: (module) => {
            if (module === 'chats' && controller.ui.activeModule.value === 'chats') {
              controller.ui.setSidebarOpen(!controller.ui.sidebarOpen.value);
            } else {
              controller.ui.setModule(module);
              controller.ui.setSidebarOpen(false);
            }
          },
          onSettings: () => controller.ui.togglePanel('settings'),
          onAccount: () => controller.ui.togglePanel('account'),
        });
        ModuleHost(controller, () => {
          if (controller.chat.activeConversation !== null) {
            controller.ui.setGroupTab('overview');
            controller.ui.openPanel('group');
          }
        });
      });
      main.className('xw-main');
    });
    this.#backdrop = backdrop;
    this.#account = AccountModal(controller.session);
    this.#settings = SettingsModal(controller.settings);
    this.#group = GroupModal(controller);
    this.#join = JoinGroupModal();
    this.addChild(this.#account.frame);
    this.addChild(this.#settings.frame);
    this.addChild(this.#group.frame);
    this.addChild(this.#join.frame);
    this.#account.onClose(() => controller.ui.closePanel());
    this.#settings.onClose(() => controller.ui.closePanel());
    this.#group.onClose(() => controller.ui.closePanel());
    this.#join.onClose(() => controller.ui.closePanel());
    this.#unsubscribers.push(
      controller.ui.panel.subscribe((panel) => this.syncPanel(panel)),
      controller.ui.sidebarOpen.subscribe((open) => {
        this.toggleClass('is-sidebar-open', open);
        this.#backdrop.attr('aria-hidden', String(!open));
      }),
    );
    this.syncPanel(controller.ui.panel.value);
    backdrop.on('click', () => controller.ui.setSidebarOpen(false));
    this.#backdrop.attr('aria-hidden', 'true');
    this.listen(document, 'keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Escape') {
        if (controller.ui.panel.value !== 'none') controller.ui.closePanel();
        else if (controller.ui.sidebarOpen.value) controller.ui.setSidebarOpen(false);
      }
    });
  }
  protected override onDispose(): void { for (const unsubscribe of this.#unsubscribers) unsubscribe(); }

  private syncPanel(panel: PanelId): void {
    if (this.#openPanel === panel) return;
    if (this.#openPanel === 'account') this.#account.setOpen(false);
    else if (this.#openPanel === 'settings') this.#settings.setOpen(false);
    else if (this.#openPanel === 'group') this.#group.setOpen(false);
    else if (this.#openPanel === 'join') this.#join.setOpen(false);
    this.#openPanel = panel;
    if (panel === 'account') { this.#account.setOpen(true); this.#account.focusCloseButton(); }
    else if (panel === 'settings') { this.#settings.setOpen(true); this.#settings.focusCloseButton(); }
    else if (panel === 'group') { this.#group.setOpen(true); this.#group.focusCloseButton(); }
    else if (panel === 'join') { this.#join.setOpen(true); this.#join.focusCloseButton(); }
  }
}
export function AppShell(controller: AppController): AppShellComponent {
  const app = new AppShellComponent(controller);
  registerChild(app);
  return app;
}
