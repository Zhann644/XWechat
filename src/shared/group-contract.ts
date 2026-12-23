/** 群权限 key 的唯一来源；后端 GroupStore 和 Web 权限页共同使用。 */
export const GROUP_PERMISSIONS = [
  'group.read',
  'group.editName',
  'group.editGxid',
  'group.readSettings',
  'group.editSettings',
  'group.dissolve',
  'members.read',
  'members.manage',
  'members.write',
  'members.leave',
  'messages.read',
  'messages.write',
  'invites.manage',
  'applications.apply',
  'applications.read',
  'applications.manage',
  'owner.transfer',
  'roles.manage',
] as const;

export type GroupPermission = (typeof GROUP_PERMISSIONS)[number];
