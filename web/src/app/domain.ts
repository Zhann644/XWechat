/**
 * UID：系统自动生成的内部账号 ID。
 * UXID：用户设置的登录别名，可用于登录；长度至少 11 位。
 */
export type AccountIdKind = 'uid' | 'uxid';

/**
 * GID：系统自动生成的内部群 ID。
 * GXID：群号，可设置并用于查找/加入群聊。
 */
export type GroupIdKind = 'gid' | 'gxid';

/**
 * public：公开群，会出现在公开群列表，并允许未加入用户自行创建邀请码加入。
 * private：私密群，不出现在公开群列表，需要成员提供邀请码。
 */
export type GroupVisibility = 'public' | 'private';

export type AccountIdentifier =
  | { readonly kind: 'uid'; readonly uid: string }
  | { readonly kind: 'uxid'; readonly uxid: string };

export type GroupIdentifier =
  | { readonly kind: 'gid'; readonly gid: string }
  | { readonly kind: 'gxid'; readonly gxid: string };

export function accountByUid(uid: string): AccountIdentifier {
  return { kind: 'uid', uid };
}

export function accountByUxid(uxid: string): AccountIdentifier {
  return { kind: 'uxid', uxid };
}

export function groupByGid(gid: string): GroupIdentifier {
  return { kind: 'gid', gid };
}

export function groupByGxid(gxid: string): GroupIdentifier {
  return { kind: 'gxid', gxid };
}

export function isGroupVisibility(
  value: string,
): value is GroupVisibility {
  return value === 'public' || value === 'private';
}
