import { Signal } from '@/core/index.js';
import type { AccountIdentifier } from '@/app/domain.js';
import type { GatewayReply } from './gateway.js';
import type { StoreClient } from './store.js';

export interface AuthSession {
  readonly uid: string;
  readonly token: string;
}

export interface AuthOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly warning?: string;
}

export interface AccountProfile {
  readonly uid: string;
  readonly nickname: string;
  readonly uxid: string;
  readonly email: string;
}

export interface ProfileOutcome {
  readonly ok: boolean;
  readonly profile?: AccountProfile;
  readonly error?: string;
}

const SESSION_KEY = 'xwechat.session';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && Boolean(value);
}

function readStoredSession(): AuthSession | undefined {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return undefined;
    const uid = parsed['uid'];
    const token = parsed['token'];
    if (typeof uid !== 'string' || typeof token !== 'string') return undefined;
    if (uid === '' || token === '') return undefined;
    return { uid, token };
  } catch {
    return undefined;
  }
}

function saveStoredSession(session: AuthSession): void {
  try {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ uid: session.uid, token: session.token }),
    );
  } catch {
    // 本地存储不可用时继续使用内存中的会话。
  }
}

function clearStoredSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // 本地存储不可用时忽略。
  }
}

function errorOf(reply: GatewayReply, fallback: string): string {
  return reply.error ?? fallback;
}

function failed(reply: GatewayReply, fallback = '操作失败'): AuthOutcome {
  return { ok: false, error: errorOf(reply, fallback) };
}

function isText(reply: GatewayReply): reply is GatewayReply & {
  readonly value: string;
} {
  return reply.ok && typeof reply.value === 'string';
}

export class AuthService {
  readonly session = new Signal<AuthSession | undefined>(undefined);
  readonly #store: StoreClient;
  #guestToken: string | undefined;
  #initialized = false;

  constructor(store: StoreClient) {
    this.#store = store;
  }

  async initialize(): Promise<void> {
    if (this.#initialized) return;
    this.#initialized = true;

    const stored = readStoredSession();
    if (stored !== undefined) {
      const continued = await this.continueSession(stored);
      if (continued.ok) return;
      clearStoredSession();
    }

    this.#store.setCredential(undefined);
    this.session.value = undefined;
    await this.ensureGuest();
  }

  async login(
    identifier: AccountIdentifier,
    password: string,
  ): Promise<AuthOutcome> {
    if (this.isLoggedIn())
      return { ok: false, error: '当前已经登录' };

    const input = (
      identifier.kind === 'uid' ? identifier.uid : identifier.uxid
    ).trim();
    if (input === '' || password === '')
      return { ok: false, error: '请输入账号标识和密码' };

    const guest = await this.ensureGuest();
    if (!guest.ok) return guest;

    const guestToken = this.#guestToken;
    if (guestToken === undefined)
      return { ok: false, error: '无法获取游客身份' };

    let targetUid = input;
    if (identifier.kind === 'uxid') {
      if (input.length < 11)
        return { ok: false, error: 'UXID 至少需要 11 个字符' };
      const resolved = await this.resolveUxid(input);
      if (resolved === undefined)
        return { ok: false, error: '找不到该 UXID' };
      targetUid = resolved;
    }
    const target = { uid: targetUid, token: guestToken };
    this.#store.setCredential(target);

    const opened = await this.#store.open('/account/login', false, true);
    if (!opened.ok) return failed(opened);
    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, password, false);
    const closed = await this.#store.close(fd);
    if (!written.ok) return failed(written);
    if (!closed.ok) return failed(closed);

    return this.loadIdentity(guestToken);
  }

  async register(
    nickname: string,
    email: string,
    uxid: string,
    password: string,
  ): Promise<AuthOutcome> {
    if (this.isLoggedIn())
      return { ok: false, error: '当前已经登录' };

    if (password === '') return { ok: false, error: '请输入密码' };
    if (uxid !== '' && uxid.length < 11)
      return { ok: false, error: 'UXID 至少需要 11 个字符' };

    const guest = await this.ensureGuest();
    if (!guest.ok) return guest;

    const guestToken = this.#guestToken;
    if (guestToken === undefined)
      return { ok: false, error: '无法获取游客身份' };

    this.#store.setCredential({ uid: '', token: guestToken });
    const opened = await this.#store.open('/account/register', false, true);
    if (!opened.ok) return failed(opened);
    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, password, false);
    const closed = await this.#store.close(fd);
    if (!written.ok) return failed(written);
    if (!closed.ok) return failed(closed);

    const identity = await this.loadIdentity(guestToken);
    if (!identity.ok) return identity;

    const session = this.session.value;
    if (session === undefined) return { ok: false, error: '注册后缺少账号信息' };

    const warnings: string[] = [];
    if (nickname.trim() !== '') {
      const saved = await this.writeProfile(session.uid, 'nickname', nickname);
      if (!saved.ok) warnings.push('昵称保存失败');
    }
    if (email.trim() !== '') {
      const saved = await this.writeProfile(session.uid, 'email', email);
      if (!saved.ok) warnings.push('邮箱保存失败');
    }
    if (uxid.trim() !== '') {
      const saved = await this.writeProfile(session.uid, 'uxid', uxid);
      if (!saved.ok) warnings.push('UXID 保存失败');
    }

    if (warnings.length > 0)
      return { ok: true, warning: warnings.join('，') };
    return { ok: true };
  }

  async logout(): Promise<AuthOutcome> {
    const opened = await this.#store.open('/account/logout', false, true);
    if (!opened.ok) return failed(opened);
    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, '', false);
    await this.#store.close(fd);
    this.#guestToken = undefined;
    this.#store.setCredential(undefined);
    this.session.value = undefined;
    clearStoredSession();
    return written.ok ? { ok: true } : failed(written, '登出失败');
  }

  async loadProfile(): Promise<ProfileOutcome> {
    const session = this.session.value;
    if (session === undefined)
      return { ok: false, error: '当前未登录' };

    const base = `/account/${encodeURIComponent(session.uid)}`;
    const [nickname, uxid, email] = await Promise.all([
      this.#store.readText(`${base}/nickname`),
      this.#store.readText(`${base}/uxid`),
      this.#store.readText(`${base}/email`),
    ]);
    if (!nickname.ok && !uxid.ok && !email.ok)
      return {
        ok: false,
        error: errorOf(nickname, '无法读取个人资料'),
      };

    return {
      ok: true,
      profile: {
        uid: session.uid,
        nickname: isText(nickname) ? nickname.value : '',
        uxid: isText(uxid) ? uxid.value : '',
        email: isText(email) ? email.value : '',
      },
    };
  }

  private async ensureGuest(): Promise<AuthOutcome> {
    if (this.#guestToken !== undefined) {
      this.#store.setCredential({ uid: '', token: this.#guestToken });
      return { ok: true };
    }

    this.#store.setCredential(undefined);
    const token = await this.#store.readText('/account/token');
    if (!isText(token) || token.value === '')
      return {
        ok: false,
        error: errorOf(token, '无法获取游客身份'),
      };

    this.#guestToken = token.value;
    this.#store.setCredential({ uid: '', token: token.value });
    return { ok: true };
  }

  private isLoggedIn(): boolean {
    return this.session.value !== undefined;
  }

  private async resolveUxid(uxid: string): Promise<string | undefined> {
    const lookup = await this.#store.readText(
      `/account/uidof/${encodeURIComponent(uxid)}`,
    );
    if (isText(lookup) && lookup.value !== '') return lookup.value;
    return undefined;
  }

  private async continueSession(stored: AuthSession): Promise<AuthOutcome> {
    this.#store.setCredential(stored);
    const opened = await this.#store.open('/account/continue', true, true);
    if (!opened.ok) return failed(opened);
    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, '', false);
    const closed = await this.#store.close(fd);
    if (!written.ok) return failed(written);
    if (!closed.ok) return failed(closed);

    return this.loadIdentity(stored.token);
  }

  private async loadIdentity(fallbackToken: string): Promise<AuthOutcome> {
    const uid = await this.#store.readText('/account/continue/uid');
    if (!isText(uid) || uid.value === '')
      return {
        ok: false,
        error: errorOf(uid, '无法读取当前账号'),
      };

    const token = await this.#store.readText('/account/continue/token');
    const resolvedToken =
      isText(token) && token.value !== '' ? token.value : fallbackToken;
    const session: AuthSession = { uid: uid.value, token: resolvedToken };
    this.#store.setCredential(session);
    this.session.value = session;
    saveStoredSession(session);
    return { ok: true };
  }

  private async writeProfile(
    uid: string,
    field: 'nickname' | 'email' | 'uxid',
    value: string,
  ): Promise<AuthOutcome> {
    const path = `/account/${encodeURIComponent(uid)}/${field}`;
    const opened = await this.#store.open(path, true, true);
    if (!opened.ok) return failed(opened);
    const fd = opened.value;
    if (typeof fd !== 'string')
      return { ok: false, error: 'invalid file descriptor' };

    const written = await this.#store.writeText(fd, value, false);
    const closed = await this.#store.close(fd);
    if (!written.ok) return failed(written);
    if (!closed.ok) return failed(closed);
    return { ok: true };
  }
}
