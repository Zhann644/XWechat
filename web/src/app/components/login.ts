import {
  Button,
  Checkbox,
  Column,
  Dropdown,
  Field,
  Input,
  Row,
  RowComponent,
  Spinner,
  Text,
  type ButtonComponent,
  type ColumnComponent,
  type InputComponent,
  type TextComponent,
} from '@/core/index.js';
import {
  accountByUid,
  accountByUxid,
  type AccountIdentifier,
} from '@/app/domain.js';
import type {
  AuthOutcome,
  AuthService,
} from '@/app/backend/auth.js';
import { reportError } from '@/app/report-error.js';

export type AuthMode = 'login' | 'register';

const FADE_DURATION = 240;
const LOADING_DURATION = 2000;
const SWITCH_DURATION = 700;
const COVER_BULGE = 18;
const COVER_RADIUS = 18;
const COVER_PADDING = 32;
const COVER_INSET = COVER_BULGE + COVER_PADDING;
const COVER_LEFT = `calc(50% - ${COVER_BULGE}px)`;
const COVER_WIDTH = `calc(50% + ${COVER_BULGE}px)`;

function loginFailureHint(error: string | undefined): string {
  if (error === 'permission denied' || error === 'invalid argument')
    return '账号或密码错误';
  if (
    error === '请输入账号标识和密码' ||
    error === 'UXID 至少需要 11 个字符' ||
    error === '找不到该 UXID' ||
    error === '当前已经登录'
  )
    return error;
  return '登录失败，请稍后重试';
}

function registerFailureHint(error: string | undefined): string {
  if (
    error === '请输入密码' ||
    error === 'UXID 至少需要 11 个字符' ||
    error === '当前已经登录' ||
    error === '注册后缺少账号信息'
  )
    return error;
  return '注册失败，请稍后重试';
}

function authShape(bulge: 'left' | 'right'): string {
  if (bulge === 'left')
    return [
      'shape(',
      'from 0% 0%,',
      `line to calc(100% - ${COVER_RADIUS}px) 0%,`,
      `curve to 100% ${COVER_RADIUS}px with 100% 0%,`,
      `line to 100% calc(100% - ${COVER_RADIUS}px),`,
      `curve to calc(100% - ${COVER_RADIUS}px) 100% with 100% 100%,`,
      'line to 0% 100%,',
      `curve to ${COVER_BULGE}px calc(100% - ${COVER_BULGE}px) with ${COVER_BULGE}px 100%,`,
      `line to ${COVER_BULGE}px ${COVER_BULGE}px,`,
      `curve to 0% 0% with ${COVER_BULGE}px 0%,`,
      'close)',
    ].join(' ');
  return [
    'shape(',
    `from ${COVER_RADIUS}px 0%,`,
    'line to 100% 0%,',
    `curve to calc(100% - ${COVER_BULGE}px) ${COVER_BULGE}px with calc(100% - ${COVER_BULGE}px) 0%,`,
    `line to calc(100% - ${COVER_BULGE}px) calc(100% - ${COVER_BULGE}px),`,
    `curve to 100% 100% with calc(100% - ${COVER_BULGE}px) 100%,`,
    `line to ${COVER_RADIUS}px 100%,`,
    `curve to 0% calc(100% - ${COVER_RADIUS}px) with 0% 100%,`,
    `line to 0% ${COVER_RADIUS}px,`,
    `curve to ${COVER_RADIUS}px 0% with 0% 0%,`,
    'close)',
  ].join(' ');
}

function authInput(placeholder: string, type: string): InputComponent {
  return Input()
    .placeholder(placeholder)
    .type(type)
    .height(36)
    .padding('0 10px')
    .borderRadius(8)
    .fontSize(12);
}

function LoginForm(
  onSubmit: (identifier: AccountIdentifier, password: string) => void,
): ColumnComponent {
  const account = authInput('输入 UXID', 'text');
  const password = authInput('请输入密码', 'password');
  const accountType = Dropdown()
    .placeholder('选择登录方式')
    .item('UXID · 登录别名', 'uxid')
    .item('UID · 系统内部编号', 'uid');
  accountType.value = 'uxid';
  const syncPlaceholder = () => {
    account.placeholder(
      accountType.value === 'uid' ? '输入 UID' : '输入 UXID',
    );
  };
  accountType.onChange(syncPlaceholder);
  syncPlaceholder();
  account.attr('data-testid', 'login-account');
  password.attr('data-testid', 'login-password');
  return Column(
    Text('登录')
      .color('var(--xw-text)')
      .fontSize(22)
      .fontWeight(650)
      .attr('data-testid', 'login-title'),
    Text('欢迎回到 XWechat').color('var(--xw-text-muted)').fontSize(11),
    Field('登录方式', accountType).labelPosition('top'),
    Field('账号标识', account).labelPosition('top'),
    Text('UXID 是用户登录别名；UID 是系统生成的内部编号。')
      .color('var(--xw-text-faint)')
      .fontSize(10.5)
      .lineHeight(1.5),
    Field('密码', password).labelPosition('top'),
    Row(
      Checkbox(),
      Text('记住我').color('var(--xw-text-muted)').fontSize(12),
    ).gap(8),
    Button('登录')
      .width('100%')
      .onClick(() => {
        const identifier =
          accountType.value === 'uid'
            ? accountByUid(account.value)
            : accountByUxid(account.value);
        onSubmit(identifier, password.value);
      })
      .attr('data-testid', 'login-submit'),
  )
    .gap(14)
    .attr('data-testid', 'login-form');
}

function RegisterForm(
  onSubmit: (
    nickname: string,
    email: string,
    uxid: string,
    password: string,
  ) => void,
): ColumnComponent {
  const nickname = authInput('请输入昵称', 'text');
  const email = authInput('you@example.com', 'email');
  const uxid = authInput('至少 11 位', 'text');
  const password = authInput('请输入密码', 'password');
  nickname.attr('data-testid', 'register-nickname');
  email.attr('data-testid', 'register-email');
  uxid.attr('data-testid', 'register-uxid');
  password.attr('data-testid', 'register-password');
  return Column(
    Text('注册')
      .color('var(--xw-text)')
      .fontSize(22)
      .fontWeight(650)
      .attr('data-testid', 'register-title'),
    Text('创建一个新的 XWechat 账号')
      .color('var(--xw-text-muted)')
      .fontSize(11),
    Field('昵称', nickname).labelPosition('top'),
    Field('UXID（登录别名）', uxid).labelPosition('top'),
    Text('至少 11 位。设置后可用 UXID 登录；UID 由系统自动生成，不需要填写。')
      .color('var(--xw-text-faint)')
      .fontSize(10.5)
      .lineHeight(1.5),
    Field('邮箱', email).labelPosition('top'),
    Field('密码', password).labelPosition('top'),
    Row(
      Checkbox(),
      Text('我同意服务条款').color('var(--xw-text-muted)').fontSize(12),
    ).gap(8),
    Button('注册')
      .width('100%')
      .onClick(() =>
        onSubmit(
          nickname.value,
          email.value,
          uxid.value,
          password.value,
        ),
      )
      .attr('data-testid', 'register-submit'),
  )
    .gap(12)
    .attr('data-testid', 'register-form');
}

export class LoginComponent extends RowComponent {
  readonly #content: RowComponent;
  readonly #loader: ColumnComponent;
  readonly #loadingText: TextComponent;
  readonly #error: TextComponent;
  readonly #loginForm: ColumnComponent;
  readonly #registerForm: ColumnComponent;
  readonly #cover: ColumnComponent;
  readonly #coverTitle: TextComponent;
  readonly #coverDescription: TextComponent;
  readonly #coverButton: ButtonComponent;
  readonly #auth: AuthService | undefined;
  #mode: AuthMode = 'login';
  #loading = false;
  #onDone: (() => void) | undefined;
  #fadeTimer: ReturnType<typeof setTimeout> | undefined;
  #finishTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(auth?: AuthService) {
    super();
    this.#auth = auth;
    this.flex(1)
      .min_height(0)
      .position('relative')
      .alignItems('stretch')
      .overflow('hidden');

    const loginForm = LoginForm((identifier, password) => {
      this.handleLogin(identifier, password);
    })
      .flex(1)
      .min_width(0)
      .padding('36px 32px 36px 40px')
      .style('transition', 'opacity 520ms var(--xw-ease)')
      .style('opacity', '1');
    const registerForm = RegisterForm(
      (nickname, email, uxid, password) => {
        this.handleRegister(nickname, email, uxid, password);
      },
    )
      .flex(1)
      .min_width(0)
      .padding('36px 40px 36px 32px')
      .style('transition', 'opacity 520ms var(--xw-ease)')
      .style('opacity', '0');

    const coverBrand = Text('XWechat')
      .color('var(--xw-text)')
      .fontSize(18)
      .fontWeight(700);
    const coverTitle = Text('还没有账号？')
      .color('var(--xw-text)')
      .fontSize(18)
      .fontWeight(650);
    const coverDescription = Text('注册一个账号，开始使用 XWechat')
      .color('var(--xw-text-muted)')
      .fontSize(11)
      .lineHeight(1.7);
    const coverButton = Button('去注册')
      .height(36)
      .padding('0 16px')
      .onClick(() => this.toggle());
    coverButton.attr('data-testid', 'auth-switch');

    const cover = Column(coverBrand, coverTitle, coverDescription, coverButton)
      .position('absolute')
      .top(0)
      .left(COVER_LEFT)
      .width(COVER_WIDTH)
      .height('100%')
      .padding(`36px ${COVER_PADDING}px 36px ${COVER_INSET}px`)
      .gap(12)
      .alignItems('flex-start')
      .justifyContent('center')
      .background('linear-gradient(145deg, #303036, #1b1b1f)')
      .style(
        'filter',
        'drop-shadow(0 18px 48px rgba(0, 0, 0, 0.45)) drop-shadow(0 0 1px rgba(255, 255, 255, 0.22))',
      )
      .style('clip-path', authShape('left'))
      .style(
        'transition',
        `left ${SWITCH_DURATION}ms var(--xw-ease), clip-path ${SWITCH_DURATION}ms var(--xw-ease), padding-left ${SWITCH_DURATION}ms var(--xw-ease), padding-right ${SWITCH_DURATION}ms var(--xw-ease)`,
      );
    cover.attr('data-testid', 'auth-cover');

    const forms = Row(loginForm, registerForm)
      .flex(1)
      .min_width(0)
      .min_height(0)
      .alignItems('stretch');
    const content = Row(forms, cover)
      .flex(1)
      .min_height(0)
      .position('relative')
      .alignItems('stretch')
      .overflow('hidden')
      .style(
        'transition',
        `opacity ${FADE_DURATION}ms var(--xw-ease), transform ${FADE_DURATION}ms var(--xw-ease)`,
      )
      .style('opacity', '1')
      .style('transform', 'translateY(0px)');
    content.attr('data-testid', 'auth-content');

    const loadingText = Text('正在加载...')
      .color('var(--xw-text-muted)')
      .fontSize(12.5);
    const loader = Column(Spinner().size(28), loadingText)
      .position('absolute')
      .top(0)
      .right(0)
      .bottom(0)
      .left(0)
      .alignItems('center')
      .justifyContent('center')
      .gap(14)
      .style('opacity', '0')
      .style('pointer-events', 'none')
      .style('transition', 'opacity 240ms var(--xw-ease)');
    loader.attr('data-testid', 'auth-loading');

    const error = Text('')
      .color('var(--xw-danger)')
      .fontSize(11.5)
      .textAlign('center')
      .position('absolute')
      .left(0)
      .right(0)
      .bottom(18)
      .style('opacity', '0')
      .style('pointer-events', 'none')
      .style('transition', 'opacity 180ms var(--xw-ease)');
    error.attr('data-testid', 'auth-error');

    this.#content = content;
    this.#loader = loader;
    this.#loadingText = loadingText;
    this.#error = error;
    this.#loginForm = loginForm;
    this.#registerForm = registerForm;
    this.#cover = cover;
    this.#coverTitle = coverTitle;
    this.#coverDescription = coverDescription;
    this.#coverButton = coverButton;

    this.addChild(content);
    this.addChild(loader);
    this.addChild(error);
  }

  get mode(): AuthMode {
    return this.#mode;
  }

  onDone(listener: () => void): this {
    this.#onDone = listener;
    return this;
  }

  toggle(): this {
    if (this.#loading) return this;
    this.#mode = this.#mode === 'login' ? 'register' : 'login';
    const register = this.#mode === 'register';

    this.#cover.style('left', register ? '0%' : COVER_LEFT);
    this.#cover.style(
      'padding-left',
      `${register ? COVER_PADDING : COVER_INSET}px`,
    );
    this.#cover.style(
      'padding-right',
      `${register ? COVER_INSET : COVER_PADDING}px`,
    );
    this.#cover.style(
      'clip-path',
      register ? authShape('right') : authShape('left'),
    );
    this.#loginForm.style('opacity', register ? '0' : '1');
    this.#registerForm.style('opacity', register ? '1' : '0');
    this.#coverTitle.text(register ? '已有账号？' : '还没有账号？');
    this.#coverDescription.text(
      register
        ? '登录已有账号，继续使用 XWechat'
        : '注册一个账号，开始使用 XWechat',
    );
    this.#coverButton.text(register ? '去登录' : '去注册');
    this.#error.style('opacity', '0');
    return this;
  }

  protected override onUnmount(): void {
    this.clearTimers();
  }

  protected override onDispose(): void {
    this.clearTimers();
  }

  private submit(): void {
    if (this.#loading) return;
    this.beginLoading(
      this.#mode === 'login' ? '正在登录，请稍候...' : '正在注册，请稍候...',
      LOADING_DURATION,
    );
  }

  private handleLogin(
    identifier: AccountIdentifier,
    password: string,
  ): void {
    const auth = this.#auth;
    if (auth === undefined) {
      this.submit();
      return;
    }
    void this.runAuth(
      () => auth.login(identifier, password),
      '正在登录，请稍候...',
      loginFailureHint,
    );
  }

  private handleRegister(
    nickname: string,
    email: string,
    uxid: string,
    password: string,
  ): void {
    const auth = this.#auth;
    if (auth === undefined) {
      this.submit();
      return;
    }
    void this.runAuth(
      () => auth.register(nickname, email, uxid, password),
      '正在注册，请稍候...',
      registerFailureHint,
    );
  }

  private async runAuth(
    request: () => Promise<AuthOutcome>,
    text: string,
    failureHint: (error: string | undefined) => string,
  ): Promise<void> {
    if (this.#loading) return;
    this.beginLoading(text);
    const result = await request();
    if (this.isDisposed) return;
    if (result.ok) {
      this.#onDone?.();
      return;
    }
    reportError(
      this.#mode === 'login' ? 'login' : 'register',
      result.error,
    );
    this.fail(failureHint(result.error));
  }

  private beginLoading(text: string, completeAfter?: number): void {
    this.#loading = true;
    this.#loadingText.text(text);
    this.#error.style('opacity', '0');
    this.#content
      .style('pointer-events', 'none')
      .style('opacity', '0')
      .style('transform', 'translateY(-24px)');

    this.#fadeTimer = setTimeout(() => {
      this.#fadeTimer = undefined;
      this.#loader.style('opacity', '1');
      if (completeAfter === undefined) return;
      this.#finishTimer = setTimeout(() => {
        this.#finishTimer = undefined;
        this.#onDone?.();
      }, completeAfter);
    }, FADE_DURATION);
  }

  private fail(message: string): void {
    this.clearTimers();
    this.#loading = false;
    this.#loader.style('opacity', '0');
    this.#content
      .style('pointer-events', 'auto')
      .style('opacity', '1')
      .style('transform', 'translateY(0px)');
    this.#error.text(message).style('opacity', '1');
  }

  private clearTimers(): void {
    if (this.#fadeTimer !== undefined) {
      clearTimeout(this.#fadeTimer);
      this.#fadeTimer = undefined;
    }
    if (this.#finishTimer !== undefined) {
      clearTimeout(this.#finishTimer);
      this.#finishTimer = undefined;
    }
  }
}

export function Login(auth?: AuthService): LoginComponent {
  return new LoginComponent(auth);
}
