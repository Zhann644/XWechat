/** 认证与当前会话身份。 */

export type AuthStatus =
  | 'booting'
  | 'signed-out'
  | 'guest'
  | 'signing-in'
  | 'registering'
  | 'signed-in'
  | 'error';

export interface AuthSession {
  readonly userId: string;
  readonly kind: 'guest' | 'user';
  readonly displayName: string;
  readonly initials: string;
}

export interface AuthState {
  readonly status: AuthStatus;
  readonly session: AuthSession | null;
  readonly error: string | null;
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface RegisterInput {
  readonly displayName: string;
  readonly email: string;
  readonly password: string;
}
