/**
 * 身份：只带 uid。token 的签发与校验由 gateway 负责，store 只按 uid 判权限。
 */
export type Credential = {
  readonly uid: string;
};

export const Credential = {
  create(uid: string): Credential {
    return { uid };
  },
};
