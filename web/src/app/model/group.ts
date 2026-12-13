/** 群信息、成员、邀请、申请与群设置。 */

export type GroupRole = 'owner' | 'admin' | 'member';

export interface GroupInfo {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly memberCount: number;
  readonly ownerName: string;
  readonly visibility: 'private' | 'public';
  readonly description: string;
}

export interface GroupMember {
  readonly userId: string;
  readonly displayName: string;
  readonly initials: string;
  readonly role: GroupRole;
}

export interface GroupInvite {
  readonly id: string;
  readonly code: string;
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

export interface GroupSettings {
  readonly name: string;
  readonly visibility: 'private' | 'public';
  readonly joinMode: 'invite' | 'request' | 'closed';
}

export type GroupTab =
  | 'overview'
  | 'members'
  | 'invites'
  | 'applications'
  | 'roles'
  | 'settings';
