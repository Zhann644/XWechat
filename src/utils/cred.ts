import type { Credential as SharedCredential } from '@shared/protocol';

/**
 * 统一身份：uid + token。gateway 缓存并把它填进调用，AccountStore 负责
 * token 的签发、存储和校验；握手前 uid / token 都是空串。
 */
export type Credential = SharedCredential;

export const Credential = {
  create(uid: string, token: string = ''): Credential {
    return { uid, token };
  },
};
