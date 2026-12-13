export interface GroupSettings {
  readonly name: string;
  readonly gxid: string;
  readonly visibility: 'private' | 'public';
}

export type GroupPermission =
  | 'group.read'
  | 'group.editName'
  | 'group.editGxid'
  | 'group.readSettings'
  | 'group.editSettings'
  | 'group.dissolve'
  | 'members.read'
  | 'members.manage'
  | 'members.write'
  | 'members.leave'
  | 'messages.read'
  | 'messages.write'
  | 'invites.manage'
  | 'applications.apply'
  | 'applications.read'
  | 'applications.manage'
  | 'owner.transfer'
  | 'roles.manage';

export type GroupPermissionCategory =
  | '群'
  | '成员'
  | '消息'
  | '邀请与申请'
  | '角色与所有权';

export interface GroupPermissionDefinition {
  readonly key: GroupPermission;
  readonly label: string;
  readonly description: string;
  readonly category: GroupPermissionCategory;
}

export const GROUP_PERMISSIONS: readonly GroupPermissionDefinition[] = [
  { key: 'group.read', label: '查看群信息', description: '查看群基础信息。', category: '群' },
  { key: 'group.editName', label: '修改群名', description: '修改群名称。', category: '群' },
  { key: 'group.editGxid', label: '修改群号', description: '修改群号。', category: '群' },
  { key: 'group.readSettings', label: '查看群设置', description: '查看设置和角色。', category: '群' },
  { key: 'group.editSettings', label: '修改群设置', description: '修改可见性和设置。', category: '群' },
  { key: 'group.dissolve', label: '解散群', description: '删除整个群。', category: '群' },
  { key: 'members.read', label: '查看成员', description: '查看成员列表。', category: '成员' },
  { key: 'members.manage', label: '管理成员', description: '移除其他成员。', category: '成员' },
  { key: 'members.write', label: '修改成员角色', description: '分配成员角色。', category: '成员' },
  { key: 'members.leave', label: '退出群', description: '主动退出群聊。', category: '成员' },
  { key: 'messages.read', label: '查看消息', description: '读取群消息。', category: '消息' },
  { key: 'messages.write', label: '发送消息', description: '发送群消息。', category: '消息' },
  { key: 'invites.manage', label: '管理邀请', description: '创建和撤销邀请。', category: '邀请与申请' },
  { key: 'applications.apply', label: '提交入群申请', description: '默认没有角色拥有。', category: '邀请与申请' },
  { key: 'applications.read', label: '查看入群申请', description: '查看申请列表。', category: '邀请与申请' },
  { key: 'applications.manage', label: '审核入群申请', description: '通过或拒绝申请。', category: '邀请与申请' },
  { key: 'owner.transfer', label: '转让群主', description: '转移群所有权。', category: '角色与所有权' },
  { key: 'roles.manage', label: '管理角色权限', description: '修改角色等级和权限。', category: '角色与所有权' },
];

export interface GroupRoleDefinition {
  readonly rank: number;
  readonly permissions: readonly GroupPermission[];
}

export interface GroupRoleBindings {
  readonly memberRole: string;
  readonly nonMemberRole: string;
  readonly formerOwnerRole: string;
}

export interface GroupRolesSettings extends GroupRoleBindings {
  readonly roles: Readonly<Record<string, GroupRoleDefinition>>;
}

export const GROUP_ROLE_LABELS: Readonly<Record<string, string>> = {
  owner: '群主',
  admin: '管理员',
  member: '成员',
  visitor: '访客',
};

export function groupRoleLabel(name: string): string {
  return GROUP_ROLE_LABELS[name] ?? name;
}

export interface GroupMember {
  readonly userId: string;
  readonly displayName: string;
  readonly initials: string;
  readonly role: string;
}

export interface GroupInvite {
  readonly id: string;
  readonly code: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly createdBy: string;
}

export interface GroupApplication {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly initials: string;
  readonly message: string;
  readonly createdAt: string;
}

export type GroupTab =
  | 'overview'
  | 'members'
  | 'invites'
  | 'applications'
  | 'roles'
  | 'settings';

export type Density = 'comfortable' | 'compact';
