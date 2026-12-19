import {
  Button,
  Column,
  ColumnComponent,
  Input,
  Row,
  Signal,
  Text,
  type Component,
  type InputComponent,
} from '@/core/index.js';
import { registerChild, withoutParent } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';
import {
  GROUP_PERMISSIONS,
  groupRoleLabel,
  type GroupApplication,
  type GroupInvite,
  type GroupMember,
  type GroupPermission,
  type GroupRolesSettings,
  type GroupSettings,
  type GroupTab,
} from '@/app/model/index.js';
import type { AppController } from '@/app/controller.js';
import {
  Avatar,
  DialogHeader,
  EmptyState,
  ModalFrame,
  type ModalFrameComponent,
} from '@/app/ui/primitives.js';
import {
  Dropdown,
  EditorActions,
  Segmented,
  Switch,
} from '@/app/ui/controls.js';

registerStyle('group', `
  .xw-group-body { flex: 1 1 auto; display: flex; min-height: 0; align-items: stretch; }
  .xw-group-nav { width: 166px; flex: 0 0 166px; gap: 2px; padding: 12px 10px; border-right: 1px solid var(--xw-border); background: var(--xw-panel); }
  .xw-group-nav-button { width: 100%; height: 32px; justify-content: flex-start; padding: 0 10px; border-radius: 8px; color: var(--xw-text-muted); font-size: 11.5px; }
  .xw-group-nav-button:hover { background: var(--xw-hover); color: var(--xw-text); }
  .xw-group-nav-button.is-active { background: var(--xw-active); color: var(--xw-text); }
  .xw-group-content { flex: 1 1 auto; min-width: 0; min-height: 0; padding: 20px 24px 28px; overflow-y: auto; }
  .xw-group-content.is-roles { padding: 0; overflow: hidden; }
  .xw-group-title { color: var(--xw-text); font-size: 16px; font-weight: 600; }
  .xw-group-subtitle { color: var(--xw-text-faint); font-size: 10.5px; }
  .xw-group-head { padding-bottom: 14px; border-bottom: 1px solid var(--xw-border); }
  .xw-group-settings-form { gap: 14px; padding-top: 18px; }
  .xw-group-field { gap: 5px; }
  .xw-group-label { color: var(--xw-text-muted); font-size: 10.5px; }
  .xw-group-help { color: var(--xw-text-faint); font-size: 10px; line-height: 1.5; }
  .xw-group-input { height: 34px; padding: 0 10px; border-radius: 9px; font-size: 12px; }
  .xw-group-state { padding: 28px 0; color: var(--xw-text-faint); font-size: 12px; text-align: center; }
  .xw-group-rows { gap: 0; }
  .xw-group-row { justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--xw-border); }
  .xw-group-row-label { color: var(--xw-text-muted); font-size: 11px; }
  .xw-group-row-value { color: var(--xw-text); font-size: 11.5px; }
  .xw-group-overview-card { gap: 14px; padding: 18px 0 20px; border-bottom: 1px solid var(--xw-border); }
  .xw-group-overview-name { color: var(--xw-text); font-size: 15px; font-weight: 600; }
  .xw-group-overview-meta { color: var(--xw-text-faint); font-size: 11px; line-height: 1.55; }
  .xw-group-status { flex: 1 1 auto; color: var(--xw-text-faint); font-size: 10.5px; }
  .xw-group-list { gap: 0; padding-top: 12px; }
  .xw-group-member { justify-content: space-between; gap: 14px; padding: 12px 0; border-bottom: 1px solid var(--xw-border); }
  .xw-group-member-copy { min-width: 0; margin-right: auto; }
  .xw-group-member-name { color: var(--xw-text); font-size: 12.5px; }
  .xw-group-member-role { color: var(--xw-text-faint); font-size: 10.5px; }
  .xw-group-invite { justify-content: space-between; gap: 14px; padding: 13px 0; border-bottom: 1px solid var(--xw-border); }
  .xw-group-invite-code { color: var(--xw-text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; letter-spacing: .04em; }
  .xw-group-invite-meta { color: var(--xw-text-faint); font-size: 10px; }
  .xw-group-application { gap: 12px; padding: 13px 0; border-bottom: 1px solid var(--xw-border); }
  .xw-group-application-copy { min-width: 0; margin-right: auto; }
  .xw-group-application-name { color: var(--xw-text); font-size: 12.5px; }
  .xw-group-application-message { color: var(--xw-text-muted); font-size: 11px; line-height: 1.5; }
  .xw-group-application-meta { align-items: flex-end; gap: 4px; }
  .xw-group-application-time { color: var(--xw-text-faint); font-size: 10px; }
  .xw-group-badge { padding: 2px 7px; border: 1px solid var(--xw-border); border-radius: 999px; color: var(--xw-text-faint); font-size: 9.5px; }
  @media (max-width: 860px) {
    .xw-group-body { flex-direction: column; }
    .xw-group-nav { width: 100%; flex: 0 0 auto; flex-direction: row; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--xw-border); }
    .xw-group-nav-button { width: auto; flex: 0 0 auto; }
    .xw-group-content { padding: 16px; }
  }
`);

interface TabMeta { readonly id: GroupTab; readonly label: string; }
const TABS: readonly TabMeta[] = [
  { id: 'overview', label: '概览' },
  { id: 'members', label: '成员' },
  { id: 'invites', label: '邀请' },
  { id: 'applications', label: '申请' },
  { id: 'roles', label: '角色权限' },
  { id: 'settings', label: '群设置' },
];

export class GroupModalComponent {
  readonly frame: ModalFrameComponent;
  readonly #controller: AppController;
  readonly #content: ColumnComponent;
  readonly #buttons = new Map<GroupTab, ReturnType<typeof Button>>();
  #views: Component[] = [];
  #onClose: (() => void) | null = null;
  #unsubscribers: Array<() => void> = [];
  #tab: GroupTab = 'overview';

  constructor(controller: AppController) {
    this.#controller = controller;
    this.frame = ModalFrame({ label: '群信息', testId: 'group-modal', size: 'xl' });
    let header!: ReturnType<typeof DialogHeader>;
    let content!: ColumnComponent;
    this.frame.append(() => {
      header = DialogHeader({
        closeLabel: '关闭群信息',
        onClose: () => this.close(),
        title: () => controller.chat.activeConversation?.name ?? '群信息',
        subtitle: () => controller.chat.activeConversation === null ? '' : `${controller.chat.activeConversation.memberCount} 位成员`,
        leading: () => { Avatar(() => controller.chat.activeConversation?.initials ?? '·', 'md'); },
      });
      const body = Row({ space: 0 }, () => {
        const nav = Column({ space: 2 }, () => {
          for (const tab of TABS) {
            const button = Button(tab.label);
            button.className('xw-group-nav-button').attr('data-testid', `group-tab-${tab.id}`);
            button.onClick(() => { this.#tab = tab.id; controller.ui.setGroupTab(tab.id); this.syncNav(); this.render(); });
            this.#buttons.set(tab.id, button);
          }
        });
        nav.className('xw-group-nav');
        content = Column({ space: 0 });
        content.className('xw-group-content xw-scroll');
      });
      body.className('xw-group-body');
    });
    this.#content = content;
    this.frame.setCloseButton(header.closeButton);
    this.#unsubscribers.push(
      controller.ui.groupTab.subscribe((tab) => { this.#tab = tab; this.syncNav(); if (this.frame.element.classList.contains('is-open')) this.render(); }),
      controller.chat.activeId.subscribe(() => { if (this.frame.element.classList.contains('is-open')) this.render(); }),
    );
    this.syncNav();
  }

  setOpen(open: boolean): void {
    this.frame.setOpen(open);
    if (open) {
      this.#tab = this.#controller.ui.groupTab.value;
      this.syncNav();
      this.render();
      this.frame.focusCloseButton();
    } else {
      this.disposeViews();
    }
  }
  focusCloseButton(): void { this.frame.focusCloseButton(); }
  onClose(listener: () => void): this { this.#onClose = listener; this.frame.onClose(() => this.close()); return this; }
  get element(): HTMLElement { return this.frame.element; }
  mount(target: HTMLElement): this { this.frame.mount(target); return this; }
  dispose(): void { for (const unsubscribe of this.#unsubscribers) unsubscribe(); this.disposeViews(); this.frame.dispose(); }
  close(): void { this.#onClose?.(); }

  private syncNav(): void { for (const [id, button] of this.#buttons) button.toggleClass('is-active', id === this.#tab); }
  private render(): void {
    withoutParent(() => {
      this.disposeViews();
      const conversation = this.#controller.chat.activeConversation;
      this.#content.toggleClass('is-roles', this.#tab === 'roles');
      if (conversation === null) {
        const empty = EmptyState({ title: '没有选中的群聊', description: '先选择一个会话。' });
        empty.mount(this.#content.element); this.#views.push(empty); return;
      }
      let view: Component;
      if (this.#tab === 'overview') view = this.overview();
      else if (this.#tab === 'settings') view = this.settings(conversation.id);
      else if (this.#tab === 'members') view = this.members(conversation.id);
      else if (this.#tab === 'roles') view = this.roles(conversation.id);
      else if (this.#tab === 'invites') view = this.invites(conversation.id);
      else view = this.applications(conversation.id);
      view.mount(this.#content.element); this.#views.push(view);
    });
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views = []; }

  private overview(): ColumnComponent {
    const controller = this.#controller;
    const conversation = controller.chat.activeConversation;
    const view = Column({ space: 0 }, () => {
      const card = Row({ space: 14 }, () => {
        Avatar(() => controller.chat.activeConversation?.initials ?? '·', 'lg');
        const copy = Column({ space: 4 }, () => {
          Text(conversation?.name ?? '群聊').className('xw-group-overview-name');
          Text(`${conversation?.memberCount ?? 0} 位成员 · 群聊`).className('xw-group-overview-meta');
          Text('这是一个由 Mock 数据驱动的群聊界面。').className('xw-group-overview-meta');
        });
        copy.className('xw-group-overview-copy');
      });
      card.className('xw-group-overview-card');
      const rows = Column({ space: 0 }, () => {
        this.row('群名称', conversation?.name ?? '—');
        this.row('群号', '未设置');
        this.row('可见性', '私有');
        this.row('当前身份', controller.session.auth.value.status === 'guest' ? '游客（只读）' : '成员');
      });
      rows.className('xw-group-rows');
    });
    view.className('xw-group-overview');
    return view;
  }
  private row(label: string, value: string): void {
    const row = Row({ space: 16 }, () => {
      Text(label).className('xw-group-row-label');
      Text(value).className('xw-group-row-value');
    });
    row.className('xw-group-row');
  }

  private settings(id: string): Component {
    return GroupSettingsView(this.#controller, id);
  }
  private members(id: string): Component {
    return GroupMembersView(this.#controller, id);
  }
  private roles(id: string): Component {
    return GroupRolesView(this.#controller, id);
  }
  private invites(id: string): Component {
    return GroupInvitesView(this.#controller, id);
  }
  private applications(id: string): Component {
    return GroupApplicationsView(this.#controller, id);
  }
}

export function GroupModal(controller: AppController): GroupModalComponent {
  return new GroupModalComponent(controller);
}

/* ---------- settings ---------- */
class GroupSettingsViewComponent extends ColumnComponent {
  readonly #controller: AppController;
  readonly #id: string;
  #views: Component[] = [];
  #name: InputComponent | null = null;
  #gxid: InputComponent | null = null;
  #visibility: ReturnType<typeof Segmented> | null = null;
  #error: string | null = null;

  constructor(controller: AppController, id: string) {
    super();
    this.#controller = controller;
    this.#id = id;
    this.className('xw-group-settings');
    void this.load();
  }
  protected override onDispose(): void { this.disposeViews(); }
  private async load(): Promise<void> {
    this.renderState('正在加载群设置…');
    const settings = await this.#controller.group.loadSettings(this.#id);
    if (this.isDisposed) return;
    if (settings === null) { this.#error = this.#controller.group.error.value ?? '加载失败。'; this.renderState(this.#error); return; }
    this.renderForm(settings);
  }
  private renderState(message: string): void {
    withoutParent(() => { this.disposeViews(); const text = Text(message); text.className('xw-group-state'); text.mount(this.element); this.#views.push(text); });
  }
  private renderForm(settings: GroupSettings): void {
    withoutParent(() => {
      this.disposeViews();
      const head = Column({ space: 3 }, () => {
        Text('群设置').className('xw-group-title');
        Text('基础信息与可见性。').className('xw-group-subtitle');
      });
      head.className('xw-group-head'); head.mount(this.element); this.#views.push(head);
      const form = Column({ space: 14 }, () => {
        this.#name = Input({ value: settings.name, placeholder: '群名称' });
        this.#name.className('xw-group-input').attr('aria-label', '群名称');
        this.#gxid = Input({ value: settings.gxid, placeholder: '例如 xwechat-design' });
        this.#gxid.className('xw-group-input').attr('aria-label', '群号');
        this.#visibility = Segmented({ label: '可见性', value: settings.visibility, options: [{ value: 'private', label: '私有' }, { value: 'public', label: '公开' }] });
        const fields = Column({ space: 12 }, () => {
          this.field('群名称', this.#name!, '最多 60 个字符。');
          this.field('群号', this.#gxid!, '留空表示未设置；设置时至少 11 个字符。');
          this.field('可见性', this.#visibility!, '公开群可被搜索和申请。');
        });
        fields.className('xw-group-settings-form');
        const actions = EditorActions({
          testPrefix: 'group-settings',
          status: () => this.statusText(),
          save: () => { void this.save(); },
          cancel: () => { void this.load(); },
        });
        if (!this.#controller.session.canWrite) {
          actions.saveButton.buttonElement.disabled = true;
          actions.cancelButton.buttonElement.disabled = true;
          if (this.#name !== null) this.#name.inputElement.disabled = true;
          if (this.#gxid !== null) this.#gxid.inputElement.disabled = true;
          this.#visibility?.setDisabled(true);
        }
      });
      form.mount(this.element); this.#views.push(form);
    });
  }
  private field(label: string, control: Component, help: string): void {
    const field = Column({ space: 5 }, () => { Text(label).className('xw-group-label'); control; Text(help).className('xw-group-help'); });
    field.className('xw-group-field');
  }
  private statusText(): string {
    return this.#error ?? (this.#controller.session.canWrite ? '' : this.#controller.session.writeBlockedReason);
  }
  private async save(): Promise<void> {
    if (this.#name === null || this.#gxid === null || this.#visibility === null) return;
    this.#error = null;
    const name = this.#name.value.trim();
    const gxid = this.#gxid.value.trim();
    if (name === '') { this.#error = '群名称不能为空。'; this.renderForm({ name, gxid, visibility: this.#visibility.value as 'private' | 'public' }); return; }
    if (gxid !== '' && gxid.length < 11) { this.#error = '群号至少 11 个字符。'; this.renderForm({ name, gxid, visibility: this.#visibility.value as 'private' | 'public' }); return; }
    const saved = await this.#controller.group.saveSettings(this.#id, { name, gxid, visibility: this.#visibility.value as 'private' | 'public' });
    if (saved === null) { this.#error = this.#controller.group.error.value ?? '保存失败。'; this.renderForm({ name, gxid, visibility: 'private' }); return; }
    this.#error = null;
    this.renderForm(saved);
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views = []; }
}
function GroupSettingsView(controller: AppController, id: string): Component {
  const view = new GroupSettingsViewComponent(controller, id);
  registerChild(view);
  return view;
}

/* ---------- members ---------- */
class GroupMembersViewComponent extends ColumnComponent {
  readonly #controller: AppController;
  readonly #id: string;
  #views: Component[] = [];
  #members: readonly GroupMember[] | null = null;
  #roles: GroupRolesSettings | null = null;
  #message = '';
  constructor(controller: AppController, id: string) { super(); this.#controller = controller; this.#id = id; void this.load(); }
  protected override onDispose(): void { this.disposeViews(); }
  private async load(): Promise<void> {
    this.renderState('正在加载成员…');
    const [members, roles] = await Promise.all([this.#controller.group.loadMembers(this.#id), this.#controller.group.loadRoles(this.#id)]);
    if (this.isDisposed) return;
    if (members === null || roles === null) { this.renderState(this.#controller.group.error.value ?? '加载失败。'); return; }
    this.#members = members; this.#roles = roles; this.renderList();
  }
  private renderState(message: string): void { withoutParent(() => { this.disposeViews(); const text = Text(message); text.className('xw-group-state'); text.mount(this.element); this.#views.push(text); }); }
  private renderList(): void {
    withoutParent(() => {
      this.disposeViews();
      const head = Column({ space: 3 }, () => { Text('成员').className('xw-group-title'); Text(`${this.#members?.length ?? 0} 位成员`).className('xw-group-subtitle'); });
      head.className('xw-group-head'); head.mount(this.element); this.#views.push(head);
      const list = Column({ space: 0 });
      list.className('xw-group-list');
      for (const member of this.#members ?? []) {
        const row = Row({ space: 12 }, () => {
          Avatar(member.initials, 'sm');
          const copy = Column({ space: 3 }, () => { Text(member.displayName).className('xw-group-member-name'); Text(groupRoleLabel(member.role)).className('xw-group-member-role'); });
          copy.className('xw-group-member-copy');
          if (member.role === 'owner') {
            Text('群主').className('xw-group-row-value');
          } else {
            const options = Object.entries(this.#roles?.roles ?? {}).filter(([name]) => name !== 'owner' && name !== this.#roles?.nonMemberRole).map(([name]) => ({ value: name, label: groupRoleLabel(name) }));
            const select = Dropdown({ label: `修改 ${member.displayName} 的角色`, value: member.role, options, testId: `member-role-${member.userId}` });
            select.setDisabled(!this.#controller.session.canWrite);
            select.onChange((role) => { void this.change(member, role); });
          }
        });
        row.className('xw-group-member'); list.addChild(row);
      }
      list.mount(this.element); this.#views.push(list);
      if (this.#message !== '') { const status = Text(this.#message); status.className('xw-group-status'); status.mount(this.element); this.#views.push(status); }
    });
  }
  private async change(member: GroupMember, role: string): Promise<void> {
    this.#message = '';
    const changed = await this.#controller.group.updateMemberRole(this.#id, member.userId, role);
    if (changed === null) { this.#message = this.#controller.group.error.value ?? '修改失败。'; this.renderList(); return; }
    this.#members = (this.#members ?? []).map((item) => item.userId === changed.userId ? changed : item);
    this.#message = `${changed.displayName} 已切换为${groupRoleLabel(changed.role)}`;
    this.renderList();
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views = []; }
}
function GroupMembersView(controller: AppController, id: string): Component { const view = new GroupMembersViewComponent(controller, id); registerChild(view); return view; }

/* ---------- invites ---------- */
class GroupInvitesViewComponent extends ColumnComponent {
  readonly #controller: AppController; readonly #id: string; #views: Component[] = [];
  constructor(controller: AppController, id: string) { super(); this.#controller = controller; this.#id = id; void this.load(); }
  protected override onDispose(): void { this.disposeViews(); }
  private async load(): Promise<void> { this.renderState('正在加载邀请…'); const items = await this.#controller.group.loadInvites(this.#id); if (this.isDisposed) return; if (items === null) { this.renderState(this.#controller.group.error.value ?? '加载失败。'); return; } this.renderList(items); }
  private renderState(message: string): void { withoutParent(() => { this.disposeViews(); const text = Text(message); text.className('xw-group-state'); text.mount(this.element); this.#views.push(text); }); }
  private renderList(items: readonly GroupInvite[]): void {
    withoutParent(() => {
      this.disposeViews();
      const head = Column({ space: 3 }, () => { Text('邀请').className('xw-group-title'); Text(`${items.length} 个邀请码`).className('xw-group-subtitle'); }); head.className('xw-group-head'); head.mount(this.element); this.#views.push(head);
      if (items.length === 0) { const empty = Text('暂无邀请'); empty.className('xw-group-state'); empty.mount(this.element); this.#views.push(empty); return; }
      const list = Column({ space: 0 }); list.className('xw-group-list');
      for (const invite of items) {
        const row = Row({ space: 14 }, () => {
          const copy = Column({ space: 3 }, () => { Text(invite.code).className('xw-group-invite-code'); Text(`由 ${invite.createdBy} 创建`).className('xw-group-invite-meta'); }); copy.className('xw-group-member-copy');
          const meta = Column({ space: 3 }, () => { Text('有效期至').className('xw-group-invite-meta'); Text(invite.expiresAt).className('xw-group-row-value'); }); meta.className('xw-group-application-meta');
        }); row.className('xw-group-invite'); list.addChild(row);
      }
      list.mount(this.element); this.#views.push(list);
    });
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views = []; }
}
function GroupInvitesView(controller: AppController, id: string): Component { const view = new GroupInvitesViewComponent(controller, id); registerChild(view); return view; }

/* ---------- applications ---------- */
class GroupApplicationsViewComponent extends ColumnComponent {
  readonly #controller: AppController; readonly #id: string; #views: Component[] = [];
  constructor(controller: AppController, id: string) { super(); this.#controller = controller; this.#id = id; void this.load(); }
  protected override onDispose(): void { this.disposeViews(); }
  private async load(): Promise<void> { this.renderState('正在加载申请…'); const items = await this.#controller.group.loadApplications(this.#id); if (this.isDisposed) return; if (items === null) { this.renderState(this.#controller.group.error.value ?? '加载失败。'); return; } this.renderList(items); }
  private renderState(message: string): void { withoutParent(() => { this.disposeViews(); const text = Text(message); text.className('xw-group-state'); text.mount(this.element); this.#views.push(text); }); }
  private renderList(items: readonly GroupApplication[]): void {
    withoutParent(() => {
      this.disposeViews();
      const head = Column({ space: 3 }, () => { Text('入群申请').className('xw-group-title'); Text(`${items.length} 条待处理申请`).className('xw-group-subtitle'); }); head.className('xw-group-head'); head.mount(this.element); this.#views.push(head);
      if (items.length === 0) { const empty = Text('暂无入群申请'); empty.className('xw-group-state'); empty.mount(this.element); this.#views.push(empty); return; }
      const list = Column({ space: 0 }); list.className('xw-group-list');
      for (const item of items) {
        const row = Row({ space: 12 }, () => {
          Avatar(item.initials, 'sm');
          const copy = Column({ space: 3 }, () => { Text(item.displayName).className('xw-group-application-name'); Text(item.message).className('xw-group-application-message'); }); copy.className('xw-group-application-copy');
          const meta = Column({ space: 4 }, () => { Text(item.createdAt).className('xw-group-application-time'); Text('待处理').className('xw-group-badge'); }); meta.className('xw-group-application-meta');
        }); row.className('xw-group-application'); list.addChild(row);
      }
      list.mount(this.element); this.#views.push(list);
    });
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views = []; }
}
function GroupApplicationsView(controller: AppController, id: string): Component { const view = new GroupApplicationsViewComponent(controller, id); registerChild(view); return view; }

/* ---------- roles ---------- */
registerStyle('group-roles', `
  .xw-group-roles { display: flex; flex: 1 1 auto; min-height: 0; height: 100%; }
  .xw-group-roles-layout { display: flex; flex: 1 1 auto; min-height: 0; height: 100%; align-items: stretch; }
  .xw-role-list { width: 216px; flex: 0 0 216px; min-height: 0; gap: 3px; padding: 12px; overflow-y: auto; border-right: 1px solid var(--xw-border); background: var(--xw-panel); }
  .xw-role-list-title { padding: 2px 8px 8px; color: var(--xw-text-faint); font-size: 10px; font-weight: 600; letter-spacing: .04em; }
  .xw-role-item { width: 100%; height: 34px; justify-content: space-between; gap: 8px; padding: 0 9px; border-radius: 8px; color: var(--xw-text-muted); font-size: 11.5px; text-align: left; }
  .xw-role-item:hover { background: var(--xw-hover); color: var(--xw-text); }
  .xw-role-item.is-active { background: var(--xw-active); color: var(--xw-text); }
  .xw-role-rank { color: var(--xw-text-faint); font-size: 9.5px; }
  .xw-role-editor { flex: 1 1 auto; min-width: 0; min-height: 0; padding: 20px 24px 28px; overflow-y: auto; }
  .xw-role-head { gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--xw-border); }
  .xw-role-title { color: var(--xw-text); font-size: 16px; font-weight: 600; }
  .xw-role-desc { color: var(--xw-text-faint); font-size: 10.5px; }
  .xw-role-rank-input { width: 96px; height: 30px; padding: 0 8px; border-radius: 7px; font-size: 11px; }
  .xw-role-section { gap: 8px; padding-top: 16px; }
  .xw-role-section-title { color: var(--xw-text-muted); font-size: 10.5px; font-weight: 600; }
  .xw-role-section-desc { color: var(--xw-text-faint); font-size: 10px; }
  .xw-permission-grid { gap: 0; border-top: 1px solid var(--xw-border); }
  .xw-permission-group { padding-top: 12px; }
  .xw-permission-group-label { padding-bottom: 5px; color: var(--xw-text-faint); font-size: 9.5px; font-weight: 600; }
  .xw-permission-row { justify-content: space-between; gap: 14px; padding: 8px 0; border-bottom: 1px solid var(--xw-border); }
  .xw-permission-copy { min-width: 0; margin-right: auto; }
  .xw-permission-label { color: var(--xw-text); font-size: 11.5px; }
  .xw-permission-desc { color: var(--xw-text-faint); font-size: 9.5px; line-height: 1.45; }
  .xw-role-field { gap: 5px; }
  .xw-role-field-label { color: var(--xw-text-muted); font-size: 10px; }
  .xw-role-create { gap: 8px; padding-top: 18px; margin-top: 18px; border-top: 1px solid var(--xw-border); }
  .xw-role-create-row { gap: 8px; }
  .xw-role-create-input { height: 30px; padding: 0 8px; border-radius: 7px; font-size: 11px; }
  .xw-role-status { color: var(--xw-text-faint); font-size: 10.5px; }
  @media (max-width: 860px) {
    .xw-role-list { width: 150px; flex-basis: 150px; padding: 8px; }
    .xw-role-editor { padding: 16px; }
  }
`);

class GroupRolesViewComponent extends ColumnComponent {
  readonly #controller: AppController;
  readonly #id: string;
  readonly #status = new Signal('');
  readonly #list: ColumnComponent;
  readonly #editor: ColumnComponent;
  #roles: GroupRolesSettings | null = null;
  #members: readonly GroupMember[] = [];
  #selected = 'member';
  #draft: GroupRolesSettings | null = null;
  #error: string | null = null;
  #views: Component[] = [];
  #listViews: Component[] = [];

  constructor(controller: AppController, id: string) {
    super();
    this.#controller = controller;
    this.#id = id;
    this.className('xw-group-roles');
    let list!: ColumnComponent;
    let editor!: ColumnComponent;
    this.buildChildren(() => {
      const layout = Row({ space: 0 }, () => {
        list = Column({ space: 3 });
        list.className('xw-role-list xw-scroll');
        editor = Column({ space: 0 });
        editor.className('xw-role-editor xw-scroll');
      });
      layout.className('xw-group-roles-layout');
    });
    this.#list = list;
    this.#editor = editor;
    void this.load();
  }
  protected override onDispose(): void {
    this.disposeViews();
    for (const view of this.#listViews) view.dispose();
    this.#listViews = [];
  }

  private async load(): Promise<void> {
    this.#status.value = '正在加载角色…';
    const [roles, members] = await Promise.all([
      this.#controller.group.loadRoles(this.#id),
      this.#controller.group.loadMembers(this.#id),
    ]);
    if (this.isDisposed) return;
    if (roles === null || members === null) {
      this.#status.value = this.#controller.group.error.value ?? '加载失败。';
      this.renderState();
      return;
    }
    this.#roles = roles;
    this.#members = members;
    this.#selected = roles.roles['member'] !== undefined && this.#selected === '' ? 'member' : (roles.roles[this.#selected] !== undefined ? this.#selected : Object.keys(roles.roles)[0] ?? 'member');
    this.#draft = cloneRoles(roles);
    this.#status.value = '';
    this.renderList();
    this.renderEditor();
  }

  private renderState(): void {
    withoutParent(() => {
      this.disposeViews();
      const text = Text(this.#status.value);
      text.className('xw-group-state');
      text.mount(this.#editor.element);
      this.#views.push(text);
    });
  }

  private renderList(): void {
    withoutParent(() => {
      for (const view of this.#listViews) view.dispose();
      this.#listViews = [];
      this.#list.element.replaceChildren();
      const title = Text('角色'); title.className('xw-role-list-title'); title.mount(this.#list.element); this.#listViews.push(title);
      for (const [name, definition] of Object.entries(this.#roles?.roles ?? {})) {
        const button = Button();
        button.className('xw-role-item').attr('data-testid', `role-item-${name}`).attr('role', 'option').attr('aria-selected', String(name === this.#selected));
        button.addChild(withoutParent(() => Text(groupRoleLabel(name))));
        const rank = withoutParent(() => Text(String(definition.rank)));
        rank.className('xw-role-rank');
        button.addChild(rank);
        button.toggleClass('is-active', name === this.#selected);
        button.onClick(() => {
          this.#selected = name;
          this.#error = null;
          this.#status.value = '';
          this.renderList();
          this.renderEditor();
        });
        button.mount(this.#list.element);
        this.#listViews.push(button);
      }
    });
  }

  private renderEditor(): void {
    withoutParent(() => {
      this.disposeViews();
      this.#editor.element.replaceChildren();
      const roles = this.#draft;
      if (roles === null) { this.renderState(); return; }
      const definition = roles.roles[this.#selected];
      if (definition === undefined) { const empty = Text('请选择角色'); empty.className('xw-group-state'); empty.mount(this.#editor.element); this.#views.push(empty); return; }
      const isOwner = this.#selected === 'owner';
      const canWrite = this.#controller.session.canWrite;
      const head = Row({ space: 12 }, () => {
        const copy = Column({ space: 3 }, () => {
          Text(groupRoleLabel(this.#selected)).className('xw-role-title');
          Text(isOwner ? '群主拥有全部权限，不能删除。' : '调整等级、权限和默认角色绑定。').className('xw-role-desc');
        });
        copy.className('xw-group-member-copy');
        const rankField = Column({ space: 4 }, () => {
          Text('等级').className('xw-role-field-label');
          const rank = Input({ value: String(definition.rank), type: 'number' });
          rank.className('xw-role-rank-input').attr('aria-label', '角色等级');
          rank.inputElement.disabled = !canWrite || isOwner;
          rank.onInput(() => { const value = Number(rank.value); if (Number.isInteger(value) && value >= 0 && value < 1000) this.setRole(this.#selected, { ...definition, rank: value }); });
        });
        rankField.className('xw-role-field');
      });
      head.className('xw-role-head');
      head.mount(this.#editor.element); this.#views.push(head);

      const permissions = Column({ space: 0 });
      permissions.className('xw-permission-grid');
      const grouped = new Map<string, Array<(typeof GROUP_PERMISSIONS)[number]>>();
      for (const item of GROUP_PERMISSIONS) {
        const bucket = grouped.get(item.category) ?? [];
        bucket.push(item);
        grouped.set(item.category, bucket);
      }
      for (const [category, items] of grouped) {
        const group = Column({ space: 0 }, () => {
          Text(category).className('xw-permission-group-label');
          for (const item of items) {
            const row = Row({ space: 14 }, () => {
              const copy = Column({ space: 3 }, () => {
                Text(item.label).className('xw-permission-label');
                Text(item.description).className('xw-permission-desc');
              });
              copy.className('xw-permission-copy');
              const control = Switch({ label: item.label, checked: definition.permissions.includes(item.key) });
              control.setDisabled(!canWrite || isOwner);
              control.onChange((checked) => { this.togglePermission(item.key, checked); });
            });
            row.className('xw-permission-row');
          }
        });
        group.className('xw-permission-group');
        permissions.addChild(group);
      }
      permissions.mount(this.#editor.element); this.#views.push(permissions);

      const bindings = Column({ space: 10 });
      bindings.className('xw-role-section');
      const bindingTitle = Text('默认角色绑定');
      bindingTitle.className('xw-role-section-title');
      bindings.addChild(bindingTitle);
      const bindingOptions = Object.keys(roles.roles).filter((name) => name !== 'owner').map((name) => ({ value: name, label: groupRoleLabel(name) }));
      for (const [key, label] of [
        ['memberRole', '群成员默认角色'],
        ['nonMemberRole', '非成员默认角色'],
        ['formerOwnerRole', '前群主默认角色'],
      ] as const) {
        const row = Row({ space: 12 }, () => {
          Text(label).className('xw-role-field-label');
          const select = Dropdown({ label, value: roles[key], options: bindingOptions, testId: `role-binding-${key}` });
          select.setDisabled(!canWrite);
          select.onChange((value) => {
            if (this.#draft === null) return;
            this.#draft = { ...this.#draft, [key]: value };
            this.#status.value = '有未保存的修改';
          });
        });
        row.className('xw-permission-row');
        bindings.addChild(row);
      }
      bindings.mount(this.#editor.element); this.#views.push(bindings);

      const actions = EditorActions({
        testPrefix: 'group-roles',
        status: () => this.#status.value,
        save: () => { void this.save(); },
        cancel: () => { void this.load(); },
      });
      actions.saveButton.buttonElement.disabled = !canWrite;
      actions.cancelButton.buttonElement.disabled = !canWrite;
      actions.mount(this.#editor.element); this.#views.push(actions);

      if (!isOwner) {
        const canDelete = canWrite && !this.#members.some((member) => member.role === this.#selected) && roles.memberRole !== this.#selected && roles.nonMemberRole !== this.#selected && roles.formerOwnerRole !== this.#selected;
        const remove = Button('删除角色');
        remove.className('xw-editor-button xw-editor-danger').attr('data-testid', 'role-delete');
        remove.buttonElement.disabled = !canDelete;
        remove.onClick(() => { void this.remove(); });
        remove.mount(this.#editor.element); this.#views.push(remove);
      }

      const create = Column({ space: 8 }, () => {
        Text('新建角色').className('xw-role-section-title');
        const row = Row({ space: 8 }, () => {
          const name = Input({ placeholder: '角色名称' }); name.className('xw-role-create-input').attr('aria-label', '新角色名称');
          const rank = Input({ placeholder: '等级 0–999', type: 'number' }); rank.className('xw-role-create-input').attr('aria-label', '新角色等级');
          const submit = Button('新建'); submit.className('xw-editor-button xw-editor-primary'); submit.onClick(() => { void this.create(name, rank); });
          if (!canWrite) { name.inputElement.disabled = true; rank.inputElement.disabled = true; submit.buttonElement.disabled = true; }
        });
        row.className('xw-role-create-row');
      });
      create.className('xw-role-create');
      create.mount(this.#editor.element); this.#views.push(create);

      if (this.#error !== null) {
        const error = Text(this.#error);
        error.className('xw-role-status');
        error.mount(this.#editor.element); this.#views.push(error);
      }
    });
  }

  private setRole(name: string, definition: { rank: number; permissions: readonly GroupPermission[] }): void {
    if (this.#draft === null) return;
    this.#draft = { ...this.#draft, roles: { ...this.#draft.roles, [name]: { rank: definition.rank, permissions: [...definition.permissions] } } };
    this.#status.value = '有未保存的修改';
  }
  private togglePermission(permission: GroupPermission, checked: boolean): void {
    const definition = this.#draft?.roles[this.#selected];
    if (definition === undefined) return;
    const permissions = new Set(definition.permissions);
    if (checked) permissions.add(permission); else permissions.delete(permission);
    this.setRole(this.#selected, { rank: definition.rank, permissions: [...permissions] });
  }
  private async save(): Promise<void> {
    if (this.#draft === null) return;
    this.#status.value = '保存中…';
    this.#error = null;
    const saved = await this.#controller.group.saveRoles(this.#id, this.#draft);
    if (saved === null) { this.#status.value = this.#controller.group.error.value ?? '保存失败。'; return; }
    this.#roles = saved;
    this.#draft = cloneRoles(saved);
    this.#status.value = '已保存';
    this.renderList();
    this.renderEditor();
  }
  private async create(name: InputComponent, rank: InputComponent): Promise<void> {
    const value = name.value.trim();
    const number = Number(rank.value);
    if (value === '') { this.#error = '角色名称不能为空。'; this.renderEditor(); return; }
    if (!Number.isInteger(number) || number < 0 || number >= 1000) { this.#error = '角色等级需要是 0–999 的整数。'; this.renderEditor(); return; }
    const saved = await this.#controller.group.createRole(this.#id, value, number);
    if (saved === null) { this.#error = this.#controller.group.error.value ?? '创建失败。'; this.renderEditor(); return; }
    this.#roles = saved;
    this.#draft = cloneRoles(saved);
    this.#selected = value;
    this.#error = null;
    this.#status.value = '角色已创建';
    this.renderList();
    this.renderEditor();
  }
  private async remove(): Promise<void> {
    const saved = await this.#controller.group.deleteRole(this.#id, this.#selected);
    if (saved === null) { this.#error = this.#controller.group.error.value ?? '删除失败。'; this.renderEditor(); return; }
    this.#roles = saved;
    this.#draft = cloneRoles(saved);
    this.#selected = Object.keys(saved.roles).find((name) => name !== 'owner') ?? 'owner';
    this.#error = null;
    this.#status.value = '角色已删除';
    this.renderList();
    this.renderEditor();
  }
  private disposeViews(): void { for (const view of this.#views) view.dispose(); this.#views = []; }
}

function cloneRoles(value: GroupRolesSettings): GroupRolesSettings {
  const roles: Record<string, { rank: number; permissions: GroupPermission[] }> = {};
  for (const [name, definition] of Object.entries(value.roles)) {
    roles[name] = { rank: definition.rank, permissions: [...definition.permissions] };
  }
  return { roles, memberRole: value.memberRole, nonMemberRole: value.nonMemberRole, formerOwnerRole: value.formerOwnerRole };
}
function GroupRolesView(controller: AppController, id: string): Component { const view = new GroupRolesViewComponent(controller, id); registerChild(view); return view; }
