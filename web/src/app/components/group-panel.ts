import {
  Button,
  Column,
  ColumnComponent,
  Row,
  Text,
  type Component,
} from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { ConversationSummary, GroupTab } from '../model/index.js';
import type { ChatStore } from '../store.js';
import type { UiStore } from '../store/ui-store.js';
import { Avatar } from './avatar.js';
import { GroupApplicationsEditor } from './group-applications-editor.js';
import { GroupInvitesEditor } from './group-invites-editor.js';
import { GroupMembersEditor } from './group-members-editor.js';
import { GroupRolesEditor } from './group-roles-editor.js';
import {
  GroupSettingsForm,
} from './group-settings-form.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';

const TABS: ReadonlyArray<{ readonly id: GroupTab; readonly label: string }> = [
  { id: 'overview', label: '概览' },
  { id: 'members', label: '成员' },
  { id: 'invites', label: '邀请' },
  { id: 'applications', label: '申请' },
  { id: 'roles', label: '角色权限' },
  { id: 'settings', label: '设置' },
];

/**
 * 群信息独立大弹窗：左侧二级导航，右侧内容区。
 * 该弹窗和账号/设置弹窗分开，由 UiStore 保证同时只打开一个。
 */
export class GroupPanelComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #ui: UiStore;
  readonly #closeButton: AppIconButtonComponent;
  readonly #body: ColumnComponent;
  readonly #tabs = new Map<GroupTab, ReturnType<typeof Button>>();
  readonly #unsubscribers: Array<() => void> = [];
  #views: Component[] = [];
  #onClose: (() => void) | null = null;

  constructor(store: ChatStore, ui: UiStore) {
    super();
    this.#store = store;
    this.#ui = ui;
    this.className('xw-group-overlay is-hidden')
      .attr('data-testid', 'group-panel')
      .attr('role', 'dialog')
      .attr('aria-modal', 'true')
      .attr('aria-label', '群信息')
      .attr('aria-hidden', 'true')
      .attr('inert', '')
      .style('display', 'none');

    this.on('click', (event) => {
      if (event.target === this.element) {
        this.#onClose?.();
      }
    });

    let closeButton!: AppIconButtonComponent;
    let body!: ColumnComponent;

    this.buildChildren(() => {
      const dialog = Column({ space: 0 }, () => {
        const head = Row({ space: 10 }, () => {
          Avatar(
            () => this.#store.activeConversation?.initials ?? '·',
            'md',
          );

          const heading = Column({ space: 2 }, () => {
            Text(() => this.#store.activeConversation?.name ?? '群信息')
              .className('xw-group-title');
            Text('群信息与权限').className('xw-group-subtitle');
          });
          heading.className('xw-group-heading');

          closeButton = AppIconButton('close', '关闭群信息');
          closeButton.onClick(() => {
            this.#onClose?.();
          });
        });
        head.className('xw-group-head');

        const layout = Row({ space: 0 }, () => {
          const nav = Column({ space: 4 }, () => {
            for (const tab of TABS) {
              const button = Button(tab.label);
              button
                .className('xw-group-tab')
                .attr('data-testid', `group-tab-${tab.id}`);
              button.onClick(() => {
                this.#ui.setGroupTab(tab.id);
              });
              this.#tabs.set(tab.id, button);
            }
          });
          nav.className('xw-group-nav');

          body = Column({ space: 0 });
          body.className('xw-group-body');
        });
        layout
          .className('xw-group-layout')
          .style('align-items', 'stretch');
      });
      dialog.className('xw-group-dialog');
    });

    this.#closeButton = closeButton;
    this.#body = body;

    const sync = (): void => {
      this.syncTabs();
      this.render();
    };
    const syncConversation = (): void => {
      this.syncTabs();
      if (this.#ui.groupTab.value !== 'settings') {
        this.render();
      }
    };
    this.#unsubscribers.push(
      this.#ui.groupTab.subscribe(sync),
      store.activeId.subscribe(sync),
      store.conversations.subscribe(syncConversation),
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
    this.disposeViews();
  }

  private syncTabs(): void {
    for (const [id, button] of this.#tabs) {
      const active = this.#ui.groupTab.value === id;
      button.toggleClass('is-active', active);
      button.attr('aria-pressed', String(active));
    }
  }

  private render(): void {
    withoutParent(() => {
      this.disposeViews();

      const conversation = this.#store.activeConversation;
      if (conversation === null) {
        this.mountNotice('选择一个群聊', '打开群聊后可以查看群信息。');
        return;
      }

      switch (this.#ui.groupTab.value) {
        case 'overview':
          this.mountOverview(conversation);
          return;
        case 'members':
          this.mountMembers(conversation);
          return;
        case 'invites':
          this.mountInvites(conversation);
          return;
        case 'applications':
          this.mountApplications(conversation);
          return;
        case 'roles':
          this.mountRoles(conversation);
          return;
        case 'settings':
          this.mountSettings(conversation);
          return;
      }
    });
  }

  private mountOverview(conversation: ConversationSummary): void {
    const settings = this.#store.groupSettings.value[conversation.id];
    const visibility =
      settings?.visibility === 'public' ? '公开' : '私有';
    const visibilityGroup =
      settings?.visibility === 'public' ? '公开群' : '私有群';

    const view = Column({ space: 16 }, () => {
      const profile = Row({ space: 12 }, () => {
        Avatar(conversation.initials, 'lg');
        const info = Column({ space: 4 }, () => {
          Text(conversation.name).className('xw-group-name');
          Text(
            `${conversation.memberCount} 位成员 · ${visibilityGroup}`,
          ).className('xw-group-meta');
        });
        info.className('xw-group-profile-info');
      });
      profile.className('xw-group-profile');

      Text('基本信息').className('xw-group-section-title');

      const rows = Column({ space: 0 }, () => {
        this.infoRow('群名称', conversation.name);
        this.infoRow('成员数量', `${conversation.memberCount}`);
        this.infoRow('群主', '—');
        this.infoRow('可见性', visibility);
      });
      rows.className('xw-group-info-rows');
    });
    view.mount(this.#body.element);
    this.#views.push(view);
  }

  private mountMembers(conversation: ConversationSummary): void {
    const editor = GroupMembersEditor(this.#store, conversation.id);
    editor.mount(this.#body.element);
    this.#views.push(editor);
  }

  private mountInvites(conversation: ConversationSummary): void {
    const editor = GroupInvitesEditor(this.#store, conversation.id);
    editor.mount(this.#body.element);
    this.#views.push(editor);
  }

  private mountApplications(conversation: ConversationSummary): void {
    const editor = GroupApplicationsEditor(
      this.#store,
      conversation.id,
    );
    editor.mount(this.#body.element);
    this.#views.push(editor);
  }

  private mountRoles(conversation: ConversationSummary): void {
    const editor = GroupRolesEditor(this.#store, conversation.id);
    editor.mount(this.#body.element);
    this.#views.push(editor);
  }

  private mountSettings(conversation: ConversationSummary): void {
    const form = GroupSettingsForm(this.#store, conversation.id);
    form.mount(this.#body.element);
    this.#views.push(form);
  }

  private infoRow(label: string, value: string): void {
    const row = Row({ space: 12 }, () => {
      Text(label).className('xw-group-row-label');
      Text(value).className('xw-group-row-value');
    });
    row.className('xw-group-row');
  }

  private mountNotice(title: string, description: string): void {
    const view = Column({ space: 6 }, () => {
      Text(title).className('xw-group-empty-title');
      Text(description).className('xw-group-empty-desc');
    });
    view
      .className('xw-group-empty')
      .attr('data-testid', `group-${this.#ui.groupTab.value}-empty`);
    view.mount(this.#body.element);
    this.#views.push(view);
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      view.dispose();
    }
    this.#views = [];
  }
}

export function GroupPanel(
  store: ChatStore,
  ui: UiStore,
): GroupPanelComponent {
  const panel = new GroupPanelComponent(store, ui);
  registerChild(panel);
  return panel;
}
