import {
  Button,
  Column,
  ColumnComponent,
  Field,
  Row,
  Text,
  type ButtonComponent,
  type TextComponent,
} from '@/core/index.js';
import { Avatar } from '@/app/components/avatar.js';
import type { AuthService } from '@/app/backend/auth.js';
import { reportError } from '@/app/report-error.js';

function initialsOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ?? '?';
}

export class ProfileDialogComponent extends ColumnComponent {
  readonly #auth: AuthService;
  readonly #avatar: TextComponent;
  readonly #nickname: TextComponent;
  readonly #uxid: TextComponent;
  readonly #email: TextComponent;
  readonly #error: TextComponent;
  readonly #logout: ButtonComponent;
  #busy = false;

  constructor(auth: AuthService) {
    super();
    this.#auth = auth;

    const session = auth.session.value;
    const avatar = Avatar('?')
      .width(64)
      .height(64)
      .fontSize(20);
    const nickname = Text('读取中...')
      .color('var(--xw-text)')
      .fontSize(19)
      .fontWeight(650);
    const status = Row(
      Text('●')
        .color('var(--xw-primary)')
        .fontSize(8),
      Text('已登录')
        .color('var(--xw-text-muted)')
        .fontSize(10.5),
    ).gap(6).alignItems('center');
    const heading = Column(nickname, status).gap(5).min_width(0);

    const uid = Text(session?.uid ?? '未登录')
      .color('var(--xw-text)')
      .fontSize(12)
      .lineHeight(1.5)
      .wordBreak('break-word');
    const uxid = Text('读取中...')
      .color('var(--xw-text)')
      .fontSize(12)
      .lineHeight(1.5)
      .wordBreak('break-word');
    const email = Text('读取中...')
      .color('var(--xw-text)')
      .fontSize(12)
      .lineHeight(1.5)
      .wordBreak('break-word');

    const details = Column(
      Field('UID · 系统内部编号', uid).controlWidth(220),
      Field('UXID · 登录别名', uxid).controlWidth(220),
      Field('邮箱', email).controlWidth(220),
    )
      .gap(12)
      .padding(14)
      .border('1px solid var(--xw-border)')
      .borderRadius(12)
      .background('var(--xw-elevated)')
      .width('100%');

    const error = Text('')
      .color('var(--xw-danger)')
      .fontSize(11.5)
      .style('opacity', '0');
    const logout = Button('退出登录').variant('danger');
    logout.attr('data-testid', 'profile-logout');
    logout.onClick(() => {
      void this.logout();
    });

    this.#avatar = avatar;
    this.#nickname = nickname;
    this.#uxid = uxid;
    this.#email = email;
    this.#error = error;
    this.#logout = logout;

    this.gap(18).addChildren([
      Text('个人主页')
        .color('var(--xw-text)')
        .fontSize(18)
        .fontWeight(650),
      Row(avatar, heading)
        .gap(16)
        .alignItems('center'),
      details,
      Text('UID 是系统自动生成的内部编号；UXID 是你可以用来登录的别名。')
        .color('var(--xw-text-faint)')
        .fontSize(10.5)
        .lineHeight(1.5),
      error,
      Row(logout).justifyContent('flex-end'),
    ]);
  }

  protected override onMount(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    const session = this.#auth.session.value;
    if (session === undefined) {
      this.showError('当前未登录');
      return;
    }

    const result = await this.#auth.loadProfile();
    if (this.isDisposed) return;
    if (!result.ok || result.profile === undefined) {
      reportError('profile', result.error);
      this.#nickname.text('无法读取昵称');
      this.#uxid.text('无法读取 UXID');
      this.#email.text('无法读取邮箱');
      this.showError('无法读取个人资料，请稍后重试');
      return;
    }

    const profile = result.profile;
    const nickname = profile.nickname.trim();
    const displayName =
      nickname !== '' ? nickname : profile.uxid.trim() !== '' ? profile.uxid : profile.uid;
    this.#avatar.text(initialsOf(displayName));
    this.#nickname.text(nickname === '' ? '未设置昵称' : nickname);
    this.#uxid.text(profile.uxid === '' ? '未设置 UXID' : profile.uxid);
    this.#email.text(profile.email === '' ? '未设置邮箱' : profile.email);
  }

  private async logout(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    this.#logout.buttonElement.disabled = true;
    const result = await this.#auth.logout();
    this.#busy = false;
    if (this.isDisposed) return;
    this.#logout.buttonElement.disabled = false;
    if (!result.ok) {
      reportError('profile-logout', result.error);
      this.showError('退出登录失败，请稍后重试');
    }
  }

  private showError(message: string): void {
    this.#error.text(message).style('opacity', '1');
  }
}

export function Profile(auth: AuthService): ProfileDialogComponent {
  return new ProfileDialogComponent(auth);
}
