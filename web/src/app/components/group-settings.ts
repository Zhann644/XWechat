import {
  Button,
  Checkbox,
  Column,
  ColumnComponent,
  Dropdown,
  Field,
  IconButton,
  Input,
  Row,
  Spinner,
  Switch,
  Tabs,
  Text,
  type ButtonComponent,
  type CheckboxComponent,
  type Component,
  type DropdownComponent,
  type InputComponent,
  type SwitchComponent,
  type TabsComponent,
  type TextComponent,
} from '@/core/index.js';
import { Avatar } from '@/app/components/avatar.js';
import type { GroupPermission } from '@shared/group-contract';
import type {
  GroupDetails,
  GroupMemberInfo,
  GroupRoleInfo,
} from '@/app/backend/chat.js';
import type { GroupVisibility } from '@/app/domain.js';
import type { ChatState } from '@/app/state.js';
import { reportError } from '@/app/report-error.js';

const PERMISSION_LABELS: Readonly<Record<GroupPermission, string>> = {
  'group.read': '查看群资料',
  'group.editName': '修改群名称',
  'group.editGxid': '修改群号',
  'group.readSettings': '查看群设置',
  'group.editSettings': '修改群设置',
  'group.dissolve': '解散群聊',
  'members.read': '查看成员',
  'members.manage': '移除成员',
  'members.write': '修改成员角色',
  'members.leave': '退出群聊',
  'messages.read': '查看消息',
  'messages.write': '发送消息',
  'invites.manage': '管理邀请码',
  'applications.apply': '申请加入',
  'applications.read': '查看入群申请',
  'applications.manage': '审批入群申请',
  'owner.transfer': '转让群主',
  'roles.manage': '管理角色权限',
};

const PERMISSION_GROUPS: ReadonlyArray<{
  readonly title: string;
  readonly permissions: readonly GroupPermission[];
}> = [
  {
    title: '群资料',
    permissions: [
      'group.read',
      'group.editName',
      'group.editGxid',
      'group.readSettings',
      'group.editSettings',
      'group.dissolve',
    ],
  },
  {
    title: '成员',
    permissions: [
      'members.read',
      'members.write',
      'members.manage',
      'members.leave',
    ],
  },
  {
    title: '消息',
    permissions: ['messages.read', 'messages.write'],
  },
  {
    title: '邀请与申请',
    permissions: [
      'invites.manage',
      'applications.apply',
      'applications.read',
      'applications.manage',
    ],
  },
  {
    title: '角色与所有权',
    permissions: ['roles.manage', 'owner.transfer'],
  },
];

const PERMISSION_LABEL_WIDTH = 164;
const ROLE_COLUMN_WIDTH = 100;
const SYSTEM_ROLES = ['owner', 'admin', 'member', 'visitor'];
const ROLE_ID_PATTERN = /^[A-Za-z0-9_@.+:-]+$/;

function roleLabel(name: string): string {
  if (name === 'owner') return '群主';
  if (name === 'admin') return '管理员';
  if (name === 'member') return '成员';
  if (name === 'visitor') return '未加入者';
  return name;
}

function isSystemRole(name: string): boolean {
  return SYSTEM_ROLES.includes(name);
}

function isValidRoleId(name: string): boolean {
  if (name === '' || name === '.' || name === '..') return false;
  return ROLE_ID_PATTERN.test(name);
}

function hint(text: string): TextComponent {
  return Text(text)
    .color('var(--xw-text-faint)')
    .fontSize(10.5)
    .lineHeight(1.5);
}

function formInput(value: string, placeholder: string): InputComponent {
  const input = Input()
    .placeholder(placeholder)
    .height(34)
    .padding('0 10px')
    .borderRadius(8)
    .fontSize(12);
  input.value = value;
  return input;
}

function permissionKey(role: string, permission: GroupPermission): string {
  return `${role}\u0000${permission}`;
}

class GroupSettingsContentComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #details: GroupDetails;
  readonly #roles: GroupRoleInfo[];
  readonly #members: GroupMemberInfo[];
  readonly #myUid: string;
  readonly #myRole: GroupRoleInfo | undefined;
  readonly #myRank: number;
  readonly #isOwner: boolean;
  readonly #onDone: () => void;
  readonly #onReload: (tabIndex: number) => void;
  readonly #tabs: TabsComponent;
  readonly #error: TextComponent;
  readonly #nameInput: InputComponent | undefined;
  readonly #gxidInput: InputComponent | undefined;
  readonly #visibilityInput: DropdownComponent | undefined;
  readonly #save: ButtonComponent | undefined;
  readonly #selfJoinSwitch: SwitchComponent;
  readonly #permissionChecks = new Map<string, CheckboxComponent>();
  #busy = false;

  constructor(
    state: ChatState,
    details: GroupDetails,
    onDone: () => void,
    onReload: (tabIndex: number) => void,
  ) {
    super();
    this.#state = state;
    this.#details = details;
    this.#roles = details.roles;
    this.#members = details.members;
    this.#onDone = onDone;
    this.#onReload = onReload;
    this.#myUid = state.auth?.session.value?.uid ?? '';
    this.#isOwner = this.#myUid === details.owner;
    const myMember = details.members.find(
      (member) => member.uid === this.#myUid,
    );
    this.#myRole = details.roles.find(
      (role) => role.name === myMember?.role,
    );
    this.#myRank = this.#myRole?.rank ?? -1;

    const canEditName = this.can('group.editName');
    const canEditGxid = this.can('group.editGxid');
    const canEditSettings = this.can('group.editSettings');
    const canManageRoles = this.can('roles.manage');

    let nameInput: InputComponent | undefined;
    let gxidInput: InputComponent | undefined;
    let visibilityInput: DropdownComponent | undefined;
    let save: ButtonComponent | undefined;

    const nameControl = canEditName
      ? (nameInput = formInput(details.name, '群聊名称'))
      : Text(details.name.trim() === '' ? '未设置群名' : details.name)
          .color('var(--xw-text)')
          .fontSize(12);
    const gxidControl = canEditGxid
      ? (gxidInput = formInput(details.gxid, '至少 11 位，可留空'))
      : Text(details.gxid === '' ? '未设置群号' : details.gxid)
          .color('var(--xw-text)')
          .fontSize(12);
    let visibilityControl: Component;
    if (canEditSettings) {
      visibilityInput = Dropdown()
        .placeholder('选择可见性')
        .item('私密群 · 不出现在公开列表', 'private')
        .item('公开群 · 出现在公开列表', 'public');
      visibilityInput.value = details.visibility;
      visibilityControl = visibilityInput;
    } else
      visibilityControl = Text(
        details.visibility === 'public' ? '公开群' : '私密群',
      )
        .color('var(--xw-text)')
        .fontSize(12);

    const nonMemberRole = this.roleOf('visitor');
    const selfJoinSwitch = Switch();
    selfJoinSwitch.checked = this.hasPermission(
      nonMemberRole,
      'invites.manage',
    );
    selfJoinSwitch.disabled(!canManageRoles);
    selfJoinSwitch.onChange((checked) => {
      void this.changeSelfJoin(checked, selfJoinSwitch);
    });
    this.#selfJoinSwitch = selfJoinSwitch;

    if (canEditName || canEditGxid || canEditSettings) {
      save = Button('保存设置');
      save.attr('data-testid', 'group-settings-save');
      save.onClick(() => {
        void this.saveBasic();
      });
    }

    this.#nameInput = nameInput;
    this.#gxidInput = gxidInput;
    this.#visibilityInput = visibilityInput;
    this.#save = save;

    const owner = details.members.find(
      (member) => member.uid === details.owner,
    );
    const ownerLabel =
      owner === undefined
        ? details.owner
        : `${owner.name} · ${owner.uid}`;
    const error = Text('')
      .color('var(--xw-danger)')
      .fontSize(11.5)
      .style('opacity', '0');
    this.#error = error;

    const basic = Column(
      Text('基本设置')
        .color('var(--xw-text)')
        .fontSize(13)
        .fontWeight(600),
      Field('群聊名称', nameControl).controlWidth(260),
      Field('群号 GXID', gxidControl).controlWidth(260),
      hint('GID 是系统生成的内部群 ID，不可修改；GXID 是群号，至少 11 位且唯一。'),
      Field('可见性', visibilityControl).controlWidth(260),
      hint('可见性只控制是否出现在公开群列表；能否自助加入由未加入者角色的 invites.manage 权限决定。'),
      Field(
        '未加入用户自助加入',
        Row(
          selfJoinSwitch,
          Text('允许未加入用户自行创建邀请码并加入')
            .color('var(--xw-text-muted)')
            .fontSize(11.5),
        )
          .gap(8)
          .alignItems('center'),
      ).controlWidth(260),
      hint('未加入者固定使用 visitor 角色；该开关对应 visitor 的 invites.manage 权限，修改立即生效。'),
      Field(
        'GID',
        Text(details.gid).color('var(--xw-text)').fontSize(12),
      ).controlWidth(320),
      Field(
        '群主',
        Text(ownerLabel).color('var(--xw-text)').fontSize(12),
      ).controlWidth(320),
      Field(
        '成员数',
        Text(String(details.members.length))
          .color('var(--xw-text)')
          .fontSize(12),
      ).controlWidth(320),
    )
      .gap(12)
      .padding('0 4px 0 0');

    const tabs = Tabs()
      .tab('基本', basic)
      .tab('成员', this.membersTab())
      .tab('角色', this.rolesTab());
    this.#tabs = tabs;
    tabs.flex(1).min_height(0);

    const footer =
      save === undefined
        ? undefined
        : Row(
            hint(
              '名称、群号、可见性修改后点击保存；其他设置修改会立即生效。',
            ).grow(1),
            save,
          )
            .gap(12)
            .alignItems('center');

    this.addChildren([
      Text('群聊设置')
        .color('var(--xw-text)')
        .fontSize(18)
        .fontWeight(650),
      tabs,
      error,
      ...(footer === undefined ? [] : [footer]),
    ]);
    this.gap(14).height('100%').min_height(0);
  }

  selectTab(index: number): void {
    this.#tabs.select(index);
  }

  private membersTab(): ColumnComponent {
    const rows: ColumnComponent[] = [];
    for (const member of this.#members) {
      const avatar = Avatar(member.initials).width(32).height(32).fontSize(11);
      const name = Text(
        member.uid === this.#myUid
          ? `${member.name}（我）`
          : member.name,
      )
        .color('var(--xw-text)')
        .fontSize(12.5)
        .fontWeight(550);
      const uid = Text(member.uid)
        .color('var(--xw-text-faint)')
        .fontSize(10.5);
      const heading = Column(name, uid).gap(2).grow(1).min_width(0);

      let roleControl: Component;
      const roles = this.assignableRoles();
      if (this.canEditMember(member) && roles.length > 0) {
        const dropdown = Dropdown()
          .placeholder('选择角色')
          .width(140)
          .min_width(140);
        for (const role of roles)
          dropdown.item(roleLabel(role.name), role.name);
        dropdown.value = member.role;
        dropdown.onChange((value) => {
          void this.changeMemberRole(member, value, dropdown);
        });
        roleControl = dropdown;
      } else
        roleControl = Text(roleLabel(member.role))
          .color('var(--xw-text-muted)')
          .fontSize(11.5);

      rows.push(
        Row(avatar, heading, roleControl)
          .gap(10)
          .alignItems('center')
          .padding('9px 0')
          .borderBottom('1px solid var(--xw-border)'),
      );
    }

    return Column(
      Text('群成员')
        .color('var(--xw-text)')
        .fontSize(13)
        .fontWeight(600),
      hint('修改成员角色受 members.write 与角色 rank 限制；群主不能直接更改身份。'),
      Column(...rows).gap(0),
    ).gap(12);
  }

  private rolesTab(): ColumnComponent {
    const children: Component[] = [
      Text('固定角色规则')
        .color('var(--xw-text)')
        .fontSize(13)
        .fontWeight(600),
      this.fixedRoleRules(),
    ];

    if (this.can('roles.manage')) children.push(this.addRoleForm());

    children.push(
      Text('权限矩阵')
        .color('var(--xw-text)')
        .fontSize(13)
        .fontWeight(600),
      hint('owner/admin/member/visitor 是系统角色，不能改名或删除；自定义角色可改 ID 和 rank，未被成员使用时可以删除。群主固定拥有全部权限。'),
      this.permissionMatrix(),
    );

    return Column(...children).gap(12);
  }

  private fixedRoleRules(): ColumnComponent {
    return Column(
      Field(
        '新成员默认角色',
        Text('成员 · member')
          .color('var(--xw-text)')
          .fontSize(12),
      ).controlWidth(220),
      Field(
        '未加入者角色',
        Text('未加入者 · visitor')
          .color('var(--xw-text)')
          .fontSize(12),
      ).controlWidth(220),
      Field(
        '原群主转让后角色',
        Text('管理员 · admin')
          .color('var(--xw-text)')
          .fontSize(12),
      ).controlWidth(220),
    ).gap(8);
  }

  private addRoleForm(): ColumnComponent {
    const idInput = formInput('', '新角色 ID');
    const rankInput = formInput('', '0-999');
    rankInput.type('number');
    rankInput.inputElement.min = '0';
    rankInput.inputElement.max = '999';
    const add = Button('添加角色')
      .height(34)
      .padding('0 14px');
    add.onClick(() => {
      void this.addRole(idInput, rankInput);
    });
    return Column(
      Text('新增角色')
        .color('var(--xw-text)')
        .fontSize(13)
        .fontWeight(600),
      hint('角色 ID 仅支持英文字母、数字和 _ @ . + : -；系统角色不可改名或删除，自定义角色未被成员使用时可删除。'),
      Row(
        Field('角色 ID', idInput).controlWidth(150),
        Field('rank', rankInput).controlWidth(80),
        add,
      )
        .gap(12)
        .alignItems('center'),
    ).gap(10);
  }

  private permissionMatrix(): Component {
    const canManageRoles = this.can('roles.manage');
    const roleHeaders: Component[] = this.#roles.map((role) =>
      this.roleHeader(role),
    );
    const header = Row(
      Text('权限')
        .color('var(--xw-text-muted)')
        .fontSize(11)
        .fontWeight(600)
        .width(PERMISSION_LABEL_WIDTH)
        .shrink(0),
      ...roleHeaders,
    )
      .alignItems('flex-end')
      .gap(0);

    const children: Component[] = [];
    for (const group of PERMISSION_GROUPS) {
      children.push(
        Text(group.title)
          .color('var(--xw-text-muted)')
          .fontSize(10.5)
          .fontWeight(600)
          .padding('8px 0 2px'),
      );
      for (const permission of group.permissions) {
        const cells = this.#roles.map((role) => {
          const checkbox = Checkbox();
          checkbox.checked = role.permissions.includes(permission);
          const editable = canManageRoles && this.canEditRole(role);
          if (!editable) checkbox.disabled(true);
          else
            checkbox.onChange((checked) => {
              void this.changeRolePermission(
                role,
                permission,
                checked,
                checkbox,
              );
            });
          this.#permissionChecks.set(
            permissionKey(role.name, permission),
            checkbox,
          );
          return Column(checkbox)
            .width(ROLE_COLUMN_WIDTH)
            .shrink(0)
            .alignItems('center');
        });
        children.push(
          Row(
            Text(PERMISSION_LABELS[permission])
              .color('var(--xw-text-muted)')
              .fontSize(11)
              .width(PERMISSION_LABEL_WIDTH)
              .shrink(0),
            ...cells,
          )
            .alignItems('center')
            .gap(0)
            .padding('3px 0'),
        );
      }
    }

    return Column(header, ...children).gap(0);
  }

  private roleHeader(role: GroupRoleInfo): Component {
    const custom = !isSystemRole(role.name);
    const editable = this.can('roles.manage') && this.canEditRole(role);
    if (custom && editable) {
      const nameInput = Input()
        .height(26)
        .width(88)
        .padding('0 5px')
        .borderRadius(6)
        .fontSize(10.5)
        .textAlign('center');
      nameInput.value = role.name;
      nameInput.onChange(() => {
        void this.renameRole(role, nameInput);
      });
      const rank = this.roleRankControl(role);
      const remove = IconButton('trash', '删除角色')
        .variant('danger')
        .size(24)
        .iconSize(14);
      if (this.#members.some((member) => member.role === role.name)) {
        remove.setDisabled(true);
        remove.attr('title', '该角色正被成员使用，不能删除');
      } else
        remove.onClick(() => {
          void this.deleteRole(role);
        });
      return Column(
        Text('自定义角色')
          .color('var(--xw-text-faint)')
          .fontSize(9.5),
        nameInput,
        Row(rank, remove).gap(4).alignItems('center'),
      )
        .gap(4)
        .alignItems('center')
        .width(ROLE_COLUMN_WIDTH)
        .shrink(0);
    }

    return Column(
      Text(roleLabel(role.name))
        .color('var(--xw-text)')
        .fontSize(11.5)
        .fontWeight(600),
      Text(custom ? '自定义角色' : role.name)
        .color('var(--xw-text-faint)')
        .fontSize(10),
      this.roleRankControl(role),
    )
      .gap(4)
      .alignItems('center')
      .width(ROLE_COLUMN_WIDTH)
      .shrink(0);
  }

  private roleRankControl(role: GroupRoleInfo): Component {
    if (role.name === 'owner' || !this.canEditRole(role))
      return Text(`rank ${role.rank}`)
        .color('var(--xw-text-faint)')
        .fontSize(10.5);
    const input = Input()
      .type('number')
      .height(26)
      .width(62)
      .padding('0 6px')
      .borderRadius(6)
      .fontSize(11)
      .textAlign('center');
    input.value = String(role.rank);
    input.inputElement.min = '0';
    input.inputElement.max = '999';
    input.inputElement.step = '1';
    input.onChange(() => {
      void this.changeRoleRank(role, input);
    });
    return input;
  }

  private async saveBasic(): Promise<void> {
    if (this.#busy) return;
    const name = this.#nameInput?.value.trim() ?? this.#details.name;
    const gxid = this.#gxidInput?.value.trim() ?? this.#details.gxid;
    const visibility: GroupVisibility =
      this.#visibilityInput?.value === 'public'
        ? 'public'
        : this.#details.visibility;
    if (
      this.#gxidInput !== undefined &&
      gxid !== '' &&
      gxid.length < 11
    ) {
      this.showError('GXID 至少需要 11 个字符');
      return;
    }

    this.#busy = true;
    if (this.#save !== undefined) this.#save.buttonElement.disabled = true;
    this.clearError();

    if (
      this.#nameInput !== undefined &&
      name !== this.#details.name
    ) {
      const updated = await this.#state.updateGroupName(
        this.#details.gid,
        name,
      );
      if (!updated.ok) {
        reportError('group-settings', updated.error);
        this.finishUpdate('保存失败，请稍后重试');
        return;
      }
    }
    if (
      this.#gxidInput !== undefined &&
      gxid !== this.#details.gxid
    ) {
      const updated = await this.#state.updateGroupGxid(
        this.#details.gid,
        gxid,
      );
      if (!updated.ok) {
        reportError('group-settings', updated.error);
        this.finishUpdate('保存失败，请稍后重试');
        return;
      }
    }
    if (
      this.#visibilityInput !== undefined &&
      visibility !== this.#details.visibility
    ) {
      const updated = await this.#state.updateGroupVisibility(
        this.#details.gid,
        visibility,
      );
      if (!updated.ok) {
        reportError('group-settings', updated.error);
        this.finishUpdate('保存失败，请稍后重试');
        return;
      }
    }

    this.#busy = false;
    if (this.#save !== undefined) this.#save.buttonElement.disabled = false;
    if (this.isDisposed) return;
    const refreshed = await this.#state.refreshGroups();
    if (!refreshed.ok) reportError('group-refresh', refreshed.error);
    if (this.isDisposed) return;
    this.#onDone();
  }

  private async changeSelfJoin(
    checked: boolean,
    control: SwitchComponent,
  ): Promise<void> {
    this.clearError();
    const updated = await this.#state.setGroupSelfJoin(
      this.#details.gid,
      checked,
    );
    if (this.isDisposed) return;
    if (!updated.ok) {
      control.checked = !checked;
      reportError('group-settings', updated.error);
      this.showError('修改自助加入失败，请稍后重试');
      return;
    }
    const role = this.roleOf('visitor');
    if (role !== undefined) {
      this.setLocalPermission(role, 'invites.manage', checked);
      const checkbox = this.#permissionChecks.get(
        permissionKey(role.name, 'invites.manage'),
      );
      if (checkbox !== undefined) checkbox.checked = checked;
    }
    this.syncSelfJoin();
  }

  private async changeMemberRole(
    member: GroupMemberInfo,
    role: string,
    dropdown: DropdownComponent,
  ): Promise<void> {
    this.clearError();
    const updated = await this.#state.updateMemberRole(
      this.#details.gid,
      member.uid,
      role,
    );
    if (this.isDisposed) return;
    if (!updated.ok) {
      dropdown.value = member.role;
      reportError('group-settings', updated.error);
      this.showError('修改成员角色失败，请稍后重试');
      return;
    }
    member.role = role;
  }

  private async changeRolePermission(
    role: GroupRoleInfo,
    permission: GroupPermission,
    checked: boolean,
    checkbox: CheckboxComponent,
  ): Promise<void> {
    this.clearError();
    const updated = await this.#state.setRolePermission(
      this.#details.gid,
      role.name,
      permission,
      checked,
    );
    if (this.isDisposed) return;
    if (!updated.ok) {
      checkbox.checked = !checked;
      reportError('group-settings', updated.error);
      this.showError('修改角色权限失败，请稍后重试');
      return;
    }
    this.setLocalPermission(role, permission, checked);
    if (
      role.name === 'visitor' &&
      permission === 'invites.manage'
    )
      this.syncSelfJoin();
  }

  private async changeRoleRank(
    role: GroupRoleInfo,
    input: InputComponent,
  ): Promise<void> {
    this.clearError();
    const value = input.value.trim();
    const rank = Number(value);
    if (
      value === '' ||
      !Number.isInteger(rank) ||
      rank < 0 ||
      rank > 999
    ) {
      input.value = String(role.rank);
      this.showError('rank 必须是 0 到 999 的整数');
      return;
    }
    if (
      this.#roles.some(
        (item) => item.name !== role.name && item.rank === rank,
      )
    ) {
      input.value = String(role.rank);
      this.showError('rank 已被其他角色使用');
      return;
    }
    const updated = await this.#state.setRoleRank(
      this.#details.gid,
      role.name,
      rank,
    );
    if (this.isDisposed) return;
    if (!updated.ok) {
      input.value = String(role.rank);
      reportError('group-settings', updated.error);
      this.showError('修改角色 rank 失败，请稍后重试');
      return;
    }
    role.rank = rank;
  }

  private async addRole(
    idInput: InputComponent,
    rankInput: InputComponent,
  ): Promise<void> {
    this.clearError();
    const name = idInput.value.trim();
    const rankValue = rankInput.value.trim();
    const rank = Number(rankValue);
    if (!isValidRoleId(name)) {
      this.showError('角色 ID 只能包含英文字母、数字和 _ @ . + : -');
      return;
    }
    if (this.#roles.some((role) => role.name === name)) {
      this.showError('该角色 ID 已存在');
      return;
    }
    if (
      rankValue === '' ||
      !Number.isInteger(rank) ||
      rank < 0 ||
      rank > 999
    ) {
      this.showError('rank 必须是 0 到 999 的整数');
      return;
    }
    if (this.#roles.some((role) => role.rank === rank)) {
      this.showError('rank 已被其他角色使用');
      return;
    }
    const updated = await this.#state.setRoleRank(
      this.#details.gid,
      name,
      rank,
    );
    if (this.isDisposed) return;
    if (!updated.ok) {
      reportError('group-settings', updated.error);
      this.showError('添加角色失败，请稍后重试');
      return;
    }
    this.#onReload(2);
  }

  private async renameRole(
    role: GroupRoleInfo,
    input: InputComponent,
  ): Promise<void> {
    this.clearError();
    const nextName = input.value.trim();
    if (nextName === role.name) return;
    if (
      nextName === '' ||
      !isValidRoleId(nextName) ||
      isSystemRole(nextName) ||
      this.#roles.some((item) => item.name === nextName)
    ) {
      input.value = role.name;
      this.showError('角色 ID 无效或已存在');
      return;
    }
    const updated = await this.#state.renameRole(
      this.#details.gid,
      role.name,
      nextName,
    );
    if (this.isDisposed) return;
    if (!updated.ok) {
      input.value = role.name;
      reportError('group-settings', updated.error);
      this.showError('修改角色 ID 失败，请稍后重试');
      return;
    }
    this.#onReload(2);
  }

  private async deleteRole(role: GroupRoleInfo): Promise<void> {
    this.clearError();
    if (this.#members.some((member) => member.role === role.name)) {
      this.showError('该角色正被成员使用，不能删除');
      return;
    }
    const updated = await this.#state.deleteRole(
      this.#details.gid,
      role.name,
    );
    if (this.isDisposed) return;
    if (!updated.ok) {
      reportError('group-settings', updated.error);
      this.showError('删除角色失败，请稍后重试');
      return;
    }
    this.#onReload(2);
  }

  private can(permission: GroupPermission): boolean {
    return this.#myRole?.permissions.includes(permission) ?? false;
  }

  private canEditMember(member: GroupMemberInfo): boolean {
    if (member.uid === this.#details.owner) return false;
    if (!this.can('members.write')) return false;
    if (this.#isOwner) return true;
    const targetRole = this.roleOf(member.role);
    return targetRole !== undefined && targetRole.rank < this.#myRank;
  }

  private canEditRole(role: GroupRoleInfo): boolean {
    if (role.name === 'owner') return false;
    if (!this.can('roles.manage')) return false;
    if (this.#isOwner) return true;
    return role.rank < this.#myRank;
  }

  private assignableRoles(): GroupRoleInfo[] {
    return this.#roles.filter((role) => {
      if (role.name === 'owner') return false;
      if (role.name === 'visitor') return false;
      if (this.#isOwner) return true;
      return role.rank < this.#myRank;
    });
  }

  private roleOf(name: string): GroupRoleInfo | undefined {
    return this.#roles.find((role) => role.name === name);
  }

  private hasPermission(
    role: GroupRoleInfo | undefined,
    permission: GroupPermission,
  ): boolean {
    return role?.permissions.includes(permission) ?? false;
  }

  private setLocalPermission(
    role: GroupRoleInfo,
    permission: GroupPermission,
    enabled: boolean,
  ): void {
    const index = role.permissions.indexOf(permission);
    if (enabled && index === -1) role.permissions.push(permission);
    if (!enabled && index !== -1) role.permissions.splice(index, 1);
  }

  private syncSelfJoin(): void {
    const role = this.roleOf('visitor');
    this.#selfJoinSwitch.checked = this.hasPermission(
      role,
      'invites.manage',
    );
  }

  private finishUpdate(hint: string): void {
    this.#busy = false;
    if (this.#save !== undefined) this.#save.buttonElement.disabled = false;
    this.showError(hint);
  }

  private showError(message: string): void {
    this.#error.text(message).style('opacity', '1');
  }

  private clearError(): void {
    this.#error.style('opacity', '0');
  }
}

export class GroupSettingsComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #gid: string;
  readonly #onDone: () => void;
  readonly #loading: ColumnComponent;
  readonly #body: ColumnComponent;
  #content: GroupSettingsContentComponent | undefined;
  #errorView: Component | undefined;
  #loadingData = false;

  constructor(state: ChatState, gid: string, onDone: () => void) {
    super();
    this.#state = state;
    this.#gid = gid;
    this.#onDone = onDone;
    this.#loading = Column(
      Spinner().size(28),
      Text('正在读取群聊设置...')
        .color('var(--xw-text-muted)')
        .fontSize(12),
    )
      .width('100%')
      .height('100%')
      .alignItems('center')
      .justifyContent('center')
      .gap(12);
    this.#body = Column()
      .height('100%')
      .min_height(0)
      .display('none');
    this.addChildren([this.#loading, this.#body]);
    this.height('100%').min_height(0);
  }

  protected override onMount(): void {
    void this.load(0);
  }

  private async load(tabIndex: number): Promise<void> {
    if (this.#loadingData) return;
    this.#loadingData = true;
    this.#loading.display('flex');
    this.#body.display('none');
    this.disposeView();
    const loaded = await this.#state.loadGroupDetails(this.#gid);
    if (this.isDisposed) return;
    this.#loadingData = false;
    if (!loaded.ok || loaded.details === undefined) {
      reportError('group-settings', loaded.error);
      this.#loading.display('none');
      this.#body.display('flex');
      const retry = Button('重试').height(34).padding('0 14px');
      retry.onClick(() => {
        void this.load(tabIndex);
      });
      this.#errorView = Column(
        Text('无法读取群聊设置')
          .color('var(--xw-text)')
          .fontSize(16)
          .fontWeight(650),
        Text('请稍后重试')
          .color('var(--xw-danger)')
          .fontSize(12)
          .lineHeight(1.6),
        Row(retry).justifyContent('flex-end'),
      ).gap(12);
      this.#body.addChild(this.#errorView);
      return;
    }

    this.#loading.display('none');
    this.#body.display('flex');
    const content = new GroupSettingsContentComponent(
      this.#state,
      loaded.details,
      this.#onDone,
      (index) => {
        void this.load(index);
      },
    );
    this.#content = content;
    this.#body.addChild(content);
    content.selectTab(tabIndex);
  }

  private disposeView(): void {
    if (this.#content !== undefined) {
      this.#content.dispose();
      this.#content = undefined;
    }
    if (this.#errorView !== undefined) {
      this.#errorView.dispose();
      this.#errorView = undefined;
    }
  }
}

export function GroupSettings(
  state: ChatState,
  gid: string,
  onDone: () => void,
): GroupSettingsComponent {
  return new GroupSettingsComponent(state, gid, onDone);
}
