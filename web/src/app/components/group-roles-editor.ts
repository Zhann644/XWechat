import {
  Button,
  Column,
  ColumnComponent,
  Input,
  InputComponent,
  Row,
  RowComponent,
  Signal,
  Text,
  type Component,
} from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import {
  GROUP_PERMISSIONS,
  groupRoleLabel,
  type GroupMember,
  type GroupPermission,
  type GroupPermissionCategory,
  type GroupRoleDefinition,
  type GroupRolesSettings,
} from '../model/index.js';
import type { ChatStore } from '../store.js';
import { Dropdown, type DropdownComponent } from './dropdown.js';
import { SettingRow, SettingsSection } from './settings-controls.js';
import { Switch, type SwitchComponent } from './switch.js';

function cloneRoles(settings: GroupRolesSettings): GroupRolesSettings {
  const roles: Record<string, GroupRoleDefinition> = {};
  for (const [name, role] of Object.entries(settings.roles)) {
    roles[name] = {
      rank: role.rank,
      permissions: [...role.permissions],
    };
  }
  return {
    roles,
    memberRole: settings.memberRole,
    nonMemberRole: settings.nonMemberRole,
    formerOwnerRole: settings.formerOwnerRole,
  };
}

function sortRoles(
  entries: Array<[string, GroupRoleDefinition]>,
): Array<[string, GroupRoleDefinition]> {
  return [...entries].sort(([nameA, roleA], [nameB, roleB]) => {
    if (nameA === 'owner') return -1;
    if (nameB === 'owner') return 1;
    if (roleA.rank !== roleB.rank) return roleB.rank - roleA.rank;
    return nameA.localeCompare(nameB);
  });
}

class RoleListItemComponent extends RowComponent {
  #onSelect: (() => void) | null = null;

  constructor(
    name: string,
    role: GroupRoleDefinition,
    active: boolean,
    locked: boolean,
  ) {
    super({ space: 8 });
    this.className('xw-role-item')
      .attr('role', 'button')
      .attr('tabindex', '0')
      .attr('data-testid', `role-item-${name}`);
    if (active) {
      this.className('is-active').attr('aria-current', 'true');
    }

    this.buildChildren(() => {
      const copy = Column({ space: 2 }, () => {
        Text(groupRoleLabel(name)).className('xw-role-item-name');
        Text(`${role.rank} · ${role.permissions.length} 项权限`).className(
          'xw-role-item-meta',
        );
      });
      copy.className('xw-role-item-copy');

      if (locked) {
        Text('锁定').className('xw-role-lock');
      }
    });

    this.on('click', () => this.#onSelect?.());
    this.on('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.#onSelect?.();
      }
    });
  }

  onSelect(listener: () => void): this {
    this.#onSelect = listener;
    return this;
  }
}

const PERMISSION_CATEGORIES: readonly GroupPermissionCategory[] = [
  '群',
  '成员',
  '消息',
  '邀请与申请',
  '角色与所有权',
];

/** 群角色权限编辑：角色列表 + rank + 18 项权限开关。 */
export class GroupRolesEditorComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #conversationId: string;
  readonly #content: ColumnComponent;
  readonly #status = new Signal('');
  readonly #selectedRole = new Signal('admin');
  readonly #unsubscribers: Array<() => void> = [];
  readonly #stateViews: Component[] = [];
  readonly #listViews: Component[] = [];
  readonly #editorViews: Component[] = [];
  readonly #permissionSwitches = new Map<string, SwitchComponent>();
  readonly #bindingControls = new Map<
    string,
    DropdownComponent
  >();

  #listContainer: ColumnComponent | null = null;
  #editorContainer: ColumnComponent | null = null;
  #rankInput: InputComponent | null = null;
  #saveButton: ReturnType<typeof Button> | null = null;
  #cancelButton: ReturnType<typeof Button> | null = null;
  #deleteButton: ReturnType<typeof Button> | null = null;
  #createButton: ReturnType<typeof Button> | null = null;
  #createNameInput: InputComponent | null = null;
  #createRankInput: InputComponent | null = null;
  #createSubmitButton: ReturnType<typeof Button> | null = null;

  #original: GroupRolesSettings | null = null;
  #draft: GroupRolesSettings | null = null;
  #loaded = false;
  #saving = false;
  #saved = false;
  #error: string | null = null;
  #requestId = 0;
  #members: readonly GroupMember[] = [];
  #creating = false;

  constructor(store: ChatStore, conversationId: string) {
    super();
    this.#store = store;
    this.#conversationId = conversationId;
    this.className('xw-group-roles')
      .attr('data-testid', 'group-roles-editor');

    let content!: ColumnComponent;
    this.buildChildren(() => {
      content = Column({ space: 0 });
      content.className('xw-group-roles-content');
    });
    this.#content = content;

    this.#unsubscribers.push(
      this.#selectedRole.subscribe(() => {
        this.renderRoleList();
        this.renderEditor();
      }),
      store.auth.subscribe(() => {
        this.syncActions();
      }),
      store.connection.subscribe(() => {
        this.syncActions();
      }),
    );
    void this.load();
  }

  protected override onDispose(): void {
    this.#requestId += 1;
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
    this.disposeState();
    this.disposeList();
    this.disposeEditor();
  }

  private async load(): Promise<void> {
    const requestId = this.#requestId + 1;
    this.#requestId = requestId;
    this.#loaded = false;
    this.#error = null;
    this.renderLoading();

    const [roles, members] = await Promise.all([
      this.#store.loadGroupRoles(this.#conversationId),
      this.#store.loadGroupMembers(this.#conversationId),
    ]);
    if (this.isDisposed || requestId !== this.#requestId) {
      return;
    }
    if (roles === null || members === null) {
      this.#error =
        this.#store.groupRolesError.value ??
        this.#store.groupMembersError.value ??
        '角色权限加载失败。';
      this.renderError();
      return;
    }
    this.#members = members;

    this.#original = cloneRoles(roles);
    this.#draft = cloneRoles(roles);
    const selected = this.#selectedRole.value;
    if (this.#draft.roles[selected] === undefined) {
      const fallback = Object.keys(this.#draft.roles).find(
        (name) => name !== 'owner',
      );
      if (fallback !== undefined) {
        this.#selectedRole.value = fallback;
      }
    }
    this.#loaded = true;
    this.renderWorkspace();
  }

  private renderLoading(): void {
    withoutParent(() => {
      this.disposeState();
      this.disposeList();
      this.disposeEditor();
      const loading = Text('正在加载角色权限…');
      loading
        .className('xw-group-settings-state')
        .attr('data-testid', 'group-roles-loading');
      loading.mount(this.#content.element);
      this.#stateViews.push(loading);
    });
  }

  private renderError(): void {
    withoutParent(() => {
      this.disposeState();
      this.disposeList();
      this.disposeEditor();
      const view = Column({ space: 8 }, () => {
        Text('角色权限加载失败').className('xw-group-settings-state-title');
        Text(this.#error ?? '请稍后重试。').className(
          'xw-group-settings-state-desc',
        );
        const retry = Button('重试');
        retry.className('xw-group-settings-retry');
        retry.onClick(() => {
          void this.load();
        });
      });
      view
        .className('xw-group-settings-state-box')
        .attr('data-testid', 'group-roles-error');
      view.mount(this.#content.element);
      this.#stateViews.push(view);
    });
  }

  private renderWorkspace(): void {
    withoutParent(() => {
      this.disposeState();
      this.disposeList();
      this.disposeEditor();

      const layout = Row({ space: 0 }, () => {
        const list = Column({ space: 4 });
        list.className('xw-roles-list');
        this.#listContainer = list;

        const editor = Column({ space: 0 });
        editor.className('xw-roles-editor');
        this.#editorContainer = editor;
      });
      layout
        .className('xw-roles-layout')
        .style('align-items', 'stretch');
      layout.mount(this.#content.element);
      this.#stateViews.push(layout);
    });

    this.renderRoleList();
    this.renderEditor();
  }

  private renderRoleList(): void {
    const list = this.#listContainer;
    const draft = this.#draft;
    if (list === null || draft === null) {
      return;
    }
    this.disposeList();

    withoutParent(() => {
      const head = Text('角色');
      head.className('xw-roles-list-title');
      head.mount(list.element);
      this.#listViews.push(head);

      const create = Button('新建角色');
      create
        .className('xw-role-create')
        .attr('data-testid', 'group-role-create');
      create.buttonElement.disabled = !this.#store.canWrite;
      this.#createButton = create;
      create.onClick(() => {
        this.#creating = true;
        this.#error = null;
        this.#saved = false;
        this.renderEditor();
      });
      create.mount(list.element);
      this.#listViews.push(create);

      for (const [name, role] of sortRoles(
        Object.entries(draft.roles),
      )) {
        const item = new RoleListItemComponent(
          name,
          role,
          this.#selectedRole.value === name,
          name === 'owner',
        );
        item.onSelect(() => {
          this.#creating = false;
          this.#selectedRole.value = name;
        });
        item.mount(list.element);
        this.#listViews.push(item);
      }
    });
  }

  private renderEditor(): void {
    const editor = this.#editorContainer;
    const draft = this.#draft;
    if (editor === null || draft === null) {
      return;
    }
    this.disposeEditor();
    this.#rankInput = null;
    this.#saveButton = null;
    this.#cancelButton = null;
    this.#deleteButton = null;
    this.#createNameInput = null;
    this.#createRankInput = null;
    this.#createSubmitButton = null;
    this.#permissionSwitches.clear();
    this.#bindingControls.clear();

    if (this.#creating) {
      this.renderCreateForm(editor);
      return;
    }

    const name = this.#selectedRole.value;
    const role = draft.roles[name];
    if (role === undefined) {
      return;
    }
    const owner = name === 'owner';

    withoutParent(() => {
      const view = Column({ space: 0 }, () => {
        const head = Column({ space: 3 }, () => {
          Text(groupRoleLabel(name)).className('xw-roles-title');
          Text(
            owner
              ? '群主固定拥有全部权限，不能修改。'
              : `等级 ${role.rank} · ${role.permissions.length} / ${GROUP_PERMISSIONS.length} 项权限`,
          ).className('xw-roles-desc');
        });
        head.className('xw-roles-editor-head');

        if (!owner) {
          SettingRow({
            label: '角色等级',
            description: '0–999 的整数，数字越大权限越高，不能重复。',
            stacked: true,
            control: () => {
              const input = Input({
                placeholder: '角色等级',
                type: 'number',
                value: String(role.rank),
              });
              input
                .className('xw-form-input')
                .attr('data-testid', 'group-role-rank');
              input.onInput(() => {
                this.updateRole({
                  rank: Number(input.value),
                });
              });
              this.#rankInput = input;
              return input;
            },
          });
        }

        if (owner) {
          const note = Text(
            `已授予全部 ${GROUP_PERMISSIONS.length} 项权限。`,
          );
          note.className('xw-roles-owner-note');
        } else {
          for (const category of PERMISSION_CATEGORIES) {
            const permissions = GROUP_PERMISSIONS.filter(
              (permission) => permission.category === category,
            );
            SettingsSection(category, null, () => {
              for (const permission of permissions) {
                SettingRow({
                  label: permission.label,
                  description: permission.description,
                  control: () => {
                    const control = Switch({
                      label: permission.label,
                      checked: role.permissions.includes(permission.key),
                    });
                    control
                      .attr(
                        'data-testid',
                        `group-permission-${permission.key}`,
                      )
                      .onChange((checked) => {
                        this.togglePermission(
                          permission.key,
                          checked,
                        );
                      });
                    this.#permissionSwitches.set(permission.key, control);
                    return control;
                  },
                });
              }
            });
          }
        }

        SettingsSection(
          '默认角色',
          '新成员、非成员和前任群主默认使用的角色。',
          () => {
            this.renderBinding(
              '默认成员角色',
              'memberRole',
              'member-role',
            );
            this.renderBinding(
              '默认访客角色',
              'nonMemberRole',
              'non-member-role',
            );
            this.renderBinding(
              '前任群主角色',
              'formerOwnerRole',
              'former-owner-role',
            );
          },
        );

        const footer = Row({ space: 10 }, () => {
          Text(() => this.#status.value).className(
            'xw-group-settings-status',
          );

          if (!owner) {
            const remove = Button('删除角色');
            remove
              .className('xw-group-settings-delete')
              .attr('data-testid', 'group-role-delete');
            remove.onClick(() => {
              void this.deleteRole();
            });
            this.#deleteButton = remove;
          }

          const cancel = Button('取消');
          cancel
            .className('xw-group-settings-cancel')
            .attr('data-testid', 'group-roles-cancel');
          cancel.onClick(() => {
            this.cancel();
          });
          this.#cancelButton = cancel;

          const save = Button('保存');
          save
            .className('xw-group-settings-save')
            .attr('data-testid', 'group-roles-save');
          save.onClick(() => {
            void this.save();
          });
          this.#saveButton = save;
        });
        footer.className('xw-group-settings-actions');

      });
      view.className('xw-roles-editor-inner');
      view.mount(editor.element);
      this.#editorViews.push(view);
    });

    this.syncActions();
  }

  private renderCreateForm(editor: ColumnComponent): void {
    withoutParent(() => {
      const view = Column({ space: 0 }, () => {
        const head = Column({ space: 3 }, () => {
          Text('新建角色').className('xw-roles-title');
          Text('新角色从空权限开始，创建后继续配置。').className(
            'xw-roles-desc',
          );
        });
        head.className('xw-roles-editor-head');

        SettingRow({
          label: '角色名称',
          description: '不能是 owner，也不能包含斜杠。',
          stacked: true,
          control: () => {
            const input = Input({ placeholder: '例如：版主' });
            input
              .className('xw-form-input')
              .attr('data-testid', 'group-role-create-name');
            this.#createNameInput = input;
            return input;
          },
        });

        SettingRow({
          label: '角色等级',
          description: '0–999 的整数，不能与已有角色重复。',
          stacked: true,
          control: () => {
            const input = Input({
              placeholder: '角色等级',
              type: 'number',
            });
            input
              .className('xw-form-input')
              .attr('data-testid', 'group-role-create-rank');
            this.#createRankInput = input;
            return input;
          },
        });

        const footer = Row({ space: 10 }, () => {
          Text(() => this.#status.value).className(
            'xw-group-settings-status',
          );

          const cancel = Button('取消');
          cancel
            .className('xw-group-settings-cancel')
            .attr('data-testid', 'group-role-create-cancel');
          cancel.onClick(() => {
            this.#creating = false;
            this.#error = null;
            this.renderEditor();
          });
          this.#cancelButton = cancel;

          const create = Button('创建角色');
          create
            .className('xw-group-settings-save')
            .attr('data-testid', 'group-role-create-submit');
          create.onClick(() => {
            void this.createRole();
          });
          this.#createSubmitButton = create;
        });
        footer.className('xw-group-settings-actions');
      });
      view.className('xw-roles-editor-inner');
      view.mount(editor.element);
      this.#editorViews.push(view);
    });
    this.syncActions();
  }

  private async createRole(): Promise<void> {
    const name = this.#createNameInput?.value.trim() ?? '';
    const rank = Number(this.#createRankInput?.value ?? '');
    if (
      name === '' ||
      name === 'owner' ||
      name.includes('/')
    ) {
      this.#error = '角色名称无效。';
      this.syncActions();
      return;
    }
    if (!Number.isInteger(rank) || rank < 0 || rank >= 1000) {
      this.#error = '角色等级需要是 0–999 的整数。';
      this.syncActions();
      return;
    }
    this.#saving = true;
    this.#error = null;
    this.syncActions();
    const saved = await this.#store.createGroupRole(
      this.#conversationId,
      name,
      rank,
    );
    if (this.isDisposed) return;
    this.#saving = false;
    if (saved === null) {
      this.#error =
        this.#store.groupRolesError.value ?? '创建角色失败。';
      this.syncActions();
      return;
    }
    this.#original = cloneRoles(saved);
    this.#draft = cloneRoles(saved);
    this.#selectedRole.value = name;
    this.#creating = false;
    this.#saved = true;
    this.renderRoleList();
    this.renderEditor();
    this.#status.value = '角色已创建';
  }

  private renderBinding(
    label: string,
    key: 'memberRole' | 'nonMemberRole' | 'formerOwnerRole',
    testId: string,
  ): void {
    const draft = this.#draft;
    if (draft === null) return;

    SettingRow({
      label,
      description: '从已有角色中选择，保存后生效。',
      stacked: true,
      control: () => {
        const current = draft[key];
        const options = this.bindingOptions(key, current);
        const control = Dropdown({
          label,
          value: current,
          testId: `group-role-binding-${testId}`,
          options: options.map(([name]) => ({
            value: name,
            label: groupRoleLabel(name),
          })),
        });
        control.onChange((value) => {
          this.updateBinding(key, value);
        });
        this.#bindingControls.set(key, control);
        return control;
      },
    });
  }

  private bindingOptions(
    key: 'memberRole' | 'nonMemberRole' | 'formerOwnerRole',
    current: string,
  ): Array<[string, GroupRoleDefinition]> {
    const draft = this.#draft;
    if (draft === null) return [];
    const excluded = new Set<string>(['owner']);
    if (key === 'memberRole') {
      excluded.add('visitor');
      excluded.add(draft.nonMemberRole);
    } else if (key === 'nonMemberRole') {
      excluded.add(draft.memberRole);
    } else {
      excluded.add(draft.nonMemberRole);
    }
    return Object.entries(draft.roles)
      .filter(
        ([name]) => !excluded.has(name) || name === current,
      )
      .sort(([, a], [, b]) => b.rank - a.rank);
  }

  private updateBinding(
    key: 'memberRole' | 'nonMemberRole' | 'formerOwnerRole',
    value: string,
  ): void {
    const draft = this.#draft;
    if (draft === null) return;
    this.#draft = { ...draft, [key]: value };
    this.#saved = false;
    this.#error = null;
    this.syncActions();
  }

  private roleInUse(name: string): boolean {
    if (name === 'owner') return true;
    const draft = this.#draft;
    if (draft === null) return true;
    if (
      draft.memberRole === name ||
      draft.nonMemberRole === name ||
      draft.formerOwnerRole === name
    ) {
      return true;
    }
    return this.#members.some((member) => member.role === name);
  }

  private async deleteRole(): Promise<void> {
    const name = this.#selectedRole.value;
    if (name === 'owner' || this.#saving) return;
    if (this.roleInUse(name)) {
      this.#error = '角色正在被使用，不能删除。';
      this.syncActions();
      return;
    }
    this.#saving = true;
    this.#error = null;
    this.syncActions();
    const saved = await this.#store.deleteGroupRole(
      this.#conversationId,
      name,
    );
    if (this.isDisposed) return;
    this.#saving = false;
    if (saved === null) {
      this.#error =
        this.#store.groupRolesError.value ?? '删除角色失败。';
      this.syncActions();
      return;
    }
    this.#original = cloneRoles(saved);
    this.#draft = cloneRoles(saved);
    const fallback =
      Object.keys(this.#draft.roles).find(
        (roleName) => roleName !== 'owner',
      ) ?? 'admin';
    this.#selectedRole.value = fallback;
    this.#saved = true;
    this.renderRoleList();
    this.renderEditor();
    this.#status.value = '角色已删除';
  }

  private updateRole(patch: Partial<GroupRoleDefinition>): void {
    const draft = this.#draft;
    const name = this.#selectedRole.value;
    if (draft === null) {
      return;
    }
    const role = draft.roles[name];
    if (role === undefined) {
      return;
    }
    const roles: Record<string, GroupRoleDefinition> = {
      ...draft.roles,
      [name]: {
        rank: patch.rank ?? role.rank,
        permissions: patch.permissions ?? role.permissions,
      },
    };
    this.#draft = { ...draft, roles };
    this.#saved = false;
    this.#error = null;
    this.syncActions();
  }

  private togglePermission(
    permission: GroupPermission,
    checked: boolean,
  ): void {
    const draft = this.#draft;
    const role = draft?.roles[this.#selectedRole.value];
    if (draft === null || role === undefined) {
      return;
    }
    const permissions = checked
      ? [...role.permissions, permission]
      : role.permissions.filter((item) => item !== permission);
    this.updateRole({ permissions });
  }

  private isDirty(): boolean {
    const draft = this.#draft;
    const original = this.#original;
    if (draft === null || original === null) {
      return false;
    }
    const names = new Set([
      ...Object.keys(draft.roles),
      ...Object.keys(original.roles),
    ]);
    if (
      draft.memberRole !== original.memberRole ||
      draft.nonMemberRole !== original.nonMemberRole ||
      draft.formerOwnerRole !== original.formerOwnerRole
    ) {
      return true;
    }
    for (const name of names) {
      const a = draft.roles[name];
      const b = original.roles[name];
      if (a === undefined || b === undefined) return true;
      if (a.rank !== b.rank) return true;
      if (a.permissions.length !== b.permissions.length) return true;
      if (
        !a.permissions.every((permission) =>
          b.permissions.includes(permission),
        )
      ) {
        return true;
      }
    }
    return false;
  }

  private syncActions(): void {
    if (!this.#loaded) {
      return;
    }
    const canWrite = this.#store.canWrite;
    const disabled = !canWrite || this.#saving;
    if (this.#rankInput !== null) {
      this.#rankInput.inputElement.disabled = disabled;
    }
    for (const control of this.#permissionSwitches.values()) {
      control.setDisabled(disabled);
    }
    for (const control of this.#bindingControls.values()) {
      control.setDisabled(disabled);
    }
    if (this.#createButton !== null) {
      this.#createButton.buttonElement.disabled = !canWrite;
    }
    if (this.#createSubmitButton !== null) {
      this.#createSubmitButton.buttonElement.disabled = disabled;
    }
    if (this.#deleteButton !== null) {
      const name = this.#selectedRole.value;
      const inUse = this.roleInUse(name);
      this.#deleteButton.buttonElement.disabled = disabled || inUse;
      this.#deleteButton.attr(
        'title',
        inUse ? '角色正在被使用，不能删除' : '删除角色',
      );
    }

    const dirty = this.isDirty();
    if (this.#saveButton !== null) {
      this.#saveButton.buttonElement.disabled = disabled || !dirty;
    }
    if (this.#cancelButton !== null) {
      this.#cancelButton.buttonElement.disabled =
        this.#saving || !dirty;
    }

    if (!canWrite) {
      this.#status.value = this.#store.writeBlockedReason.replace(
        '操作',
        '修改角色权限',
      );
    } else if (this.#saving) {
      this.#status.value = '保存中…';
    } else if (this.#error !== null) {
      this.#status.value = this.#error;
    } else if (dirty) {
      this.#status.value = '有未保存的修改';
    } else if (this.#saved) {
      this.#status.value = '已保存';
    } else {
      this.#status.value = '';
    }
  }

  private cancel(): void {
    if (this.#original === null || this.#saving) {
      return;
    }
    this.#draft = cloneRoles(this.#original);
    this.#error = null;
    this.#saved = false;
    this.renderRoleList();
    this.renderEditor();
  }

  private async save(): Promise<void> {
    const draft = this.#draft;
    if (draft === null || this.#saving) {
      return;
    }

    const ranks = new Set<number>();
    for (const [name, role] of Object.entries(draft.roles)) {
      if (name === 'owner') continue;
      if (
        !Number.isInteger(role.rank) ||
        role.rank < 0 ||
        role.rank >= 1000
      ) {
        this.#error = '角色等级需要是 0–999 的整数。';
        this.syncActions();
        return;
      }
      if (ranks.has(role.rank)) {
        this.#error = '角色等级不能重复。';
        this.syncActions();
        return;
      }
      ranks.add(role.rank);
    }

    this.#saving = true;
    this.#error = null;
    this.syncActions();
    const saved = await this.#store.saveGroupRoles(
      this.#conversationId,
      draft,
    );
    if (this.isDisposed) {
      return;
    }
    this.#saving = false;
    if (saved === null) {
      this.#error =
        this.#store.groupRolesError.value ?? '保存失败，请重试。';
      this.syncActions();
      return;
    }

    this.#original = cloneRoles(saved);
    this.#draft = cloneRoles(saved);
    this.#saved = true;
    this.renderRoleList();
    this.syncActions();
  }

  private disposeState(): void {
    for (const view of this.#stateViews) {
      view.dispose();
    }
    this.#stateViews.length = 0;
    this.#listContainer = null;
    this.#editorContainer = null;
  }

  private disposeList(): void {
    for (const view of this.#listViews) {
      view.dispose();
    }
    this.#listViews.length = 0;
  }

  private disposeEditor(): void {
    for (const view of this.#editorViews) {
      view.dispose();
    }
    this.#editorViews.length = 0;
  }
}

export function GroupRolesEditor(
  store: ChatStore,
  conversationId: string,
): GroupRolesEditorComponent {
  const editor = new GroupRolesEditorComponent(store, conversationId);
  registerChild(editor);
  return editor;
}
