import {
  Button,
  ColumnComponent,
  Dropdown,
  Field,
  Input,
  Row,
  Text,
  type ButtonComponent,
  type DropdownComponent,
  type InputComponent,
  type TextComponent,
} from '@/core/index.js';
import {
  groupByGid,
  groupByGxid,
  type GroupVisibility,
} from '@/app/domain.js';
import type { ChatState } from '@/app/state.js';
import { reportError } from '@/app/report-error.js';

function formInput(placeholder: string): InputComponent {
  return Input()
    .placeholder(placeholder)
    .height(36)
    .padding('0 10px')
    .borderRadius(8)
    .fontSize(12);
}

function hintText(text: string): TextComponent {
  return Text(text)
    .color('var(--xw-text-faint)')
    .fontSize(10.5)
    .lineHeight(1.5);
}

function errorText(): TextComponent {
  return Text('')
    .color('var(--xw-danger)')
    .fontSize(11.5)
    .style('opacity', '0');
}

function secondaryButton(label: string): ButtonComponent {
  return Button(label)
    .height(34)
    .padding('0 14px')
    .style('background', 'transparent')
    .style('border', '1px solid var(--xw-border-strong)')
    .style('color', 'var(--xw-text-muted)');
}

export class CreateGroupDialogComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #onDone: () => void;
  readonly #name: InputComponent;
  readonly #gxid: InputComponent;
  readonly #visibility: DropdownComponent;
  readonly #error: TextComponent;
  readonly #create: ButtonComponent;
  #busy = false;

  constructor(state: ChatState, onDone: () => void) {
    super();
    this.#state = state;
    this.#onDone = onDone;

    const name = formInput('群聊展示名称');
    const gxid = formInput('例如 xwechat-design');
    const visibility = Dropdown()
      .placeholder('选择可见性')
      .item('私密群 · 仅成员邀请', 'private')
      .item('公开群 · 可发现且可自助加入', 'public');
    visibility.value = 'private';
    const visibilityHint = hintText(
      '私密群：不出现在公开群列表，需要成员提供邀请码。',
    );
    visibility.onChange((value) => {
      visibilityHint.text(
        value === 'public'
          ? '公开群：会出现在公开群列表，并允许未加入用户自行创建邀请码加入。'
          : '私密群：不出现在公开群列表，需要成员提供邀请码。',
      );
    });

    const error = errorText();
    const cancel = secondaryButton('取消');
    cancel.onClick(() => onDone());
    const create = Button('创建')
      .height(34)
      .padding('0 14px');
    create.attr('data-testid', 'create-group-submit');
    create.onClick(() => {
      void this.submit();
    });

    this.#name = name;
    this.#gxid = gxid;
    this.#visibility = visibility;
    this.#error = error;
    this.#create = create;

    this.flex(1)
      .min_height(0)
      .gap(12)
      .addChildren([
        Text('新建群聊')
          .color('var(--xw-text)')
          .fontSize(18)
          .fontWeight(650),
        hintText(
          'GID 是系统生成的内部群 ID；GXID 是群号，用于查找和加入公开群。',
        ),
        Field('群聊名称', name).labelPosition('top'),
        Field('可见性', visibility).labelPosition('top'),
        visibilityHint,
        Field('群号 GXID', gxid).labelPosition('top'),
        hintText(
          'GXID 至少 11 位且不可与其他群重复；公开群必须填写，私密群可以留空。',
        ),
        error,
        Row(cancel, create)
          .gap(8)
          .justifyContent('flex-end'),
      ]);
  }

  private async submit(): Promise<void> {
    if (this.#busy) return;
    const name = this.#name.value.trim();
    const gxid = this.#gxid.value.trim();
    const visibility: GroupVisibility =
      this.#visibility.value === 'public' ? 'public' : 'private';
    if (name === '') {
      this.showError('请输入群聊名称');
      return;
    }
    if (visibility === 'public' && gxid === '') {
      this.showError('公开群需要填写群号 GXID');
      return;
    }

    this.#busy = true;
    this.#create.buttonElement.disabled = true;
    const result = await this.#state.createGroup(name, gxid, visibility);
    this.#busy = false;
    this.#create.buttonElement.disabled = false;
    if (result.ok) {
      this.#onDone();
      return;
    }
    reportError('create-group', result.error);
    this.showError('创建群聊失败，请稍后重试');
  }

  private showError(message: string): void {
    this.#error.text(message).style('opacity', '1');
  }
}

export class JoinPublicGroupDialogComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #onDone: () => void;
  readonly #gxid: InputComponent;
  readonly #error: TextComponent;
  readonly #join: ButtonComponent;
  #busy = false;

  constructor(state: ChatState, onDone: () => void) {
    super();
    this.#state = state;
    this.#onDone = onDone;

    const gxid = formInput('公开群的群号 GXID');
    const error = errorText();
    const cancel = secondaryButton('取消');
    cancel.onClick(() => onDone());
    const join = Button('加入')
      .height(34)
      .padding('0 14px');
    join.attr('data-testid', 'join-public-group-submit');
    join.onClick(() => {
      void this.submit();
    });

    this.#gxid = gxid;
    this.#error = error;
    this.#join = join;

    this.flex(1)
      .min_height(0)
      .gap(14)
      .addChildren([
        Text('加入公开群聊')
          .color('var(--xw-text)')
          .fontSize(18)
          .fontWeight(650),
        hintText(
          '公开群可由任何用户凭群号加入。这里填写的是 GXID（群号），不是系统内部 GID。',
        ),
        Field('群号 GXID', gxid).labelPosition('top'),
        hintText('加入时由客户端自动创建并兑换邀请码，不需要手动输入邀请码。'),
        error,
        Row(cancel, join)
          .gap(8)
          .justifyContent('flex-end'),
      ]);
  }

  private async submit(): Promise<void> {
    if (this.#busy) return;
    const gxid = this.#gxid.value.trim();
    if (gxid === '') {
      this.showError('请输入群号 GXID');
      return;
    }

    this.#busy = true;
    this.#join.buttonElement.disabled = true;
    const result = await this.#state.joinPublicGroup(gxid);
    this.#busy = false;
    this.#join.buttonElement.disabled = false;
    if (result.ok) {
      this.#onDone();
      return;
    }
    reportError('join-public-group', result.error);
    this.showError('加入群聊失败，请稍后重试');
  }

  private showError(message: string): void {
    this.#error.text(message).style('opacity', '1');
  }
}

export class JoinGroupDialogComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #onDone: () => void;
  readonly #kind: DropdownComponent;
  readonly #group: InputComponent;
  readonly #code: InputComponent;
  readonly #error: TextComponent;
  readonly #join: ButtonComponent;
  #busy = false;

  constructor(state: ChatState, onDone: () => void) {
    super();
    this.#state = state;
    this.#onDone = onDone;

    const kind = Dropdown()
      .placeholder('选择群标识')
      .item('GXID · 群号', 'gxid')
      .item('GID · 系统内部群 ID', 'gid');
    kind.value = 'gxid';
    const group = formInput('输入群号 GXID');
    kind.onChange((value) => {
      group.placeholder(
        value === 'gid' ? '输入系统内部群 ID' : '输入群号 GXID',
      );
    });
    const code = formInput('邀请码');
    const error = errorText();
    const cancel = secondaryButton('取消');
    cancel.onClick(() => onDone());
    const join = Button('加入')
      .height(34)
      .padding('0 14px');
    join.attr('data-testid', 'join-private-group-submit');
    join.onClick(() => {
      void this.submit();
    });

    this.#kind = kind;
    this.#group = group;
    this.#code = code;
    this.#error = error;
    this.#join = join;

    this.flex(1)
      .min_height(0)
      .gap(12)
      .addChildren([
        Text('使用邀请码加入')
          .color('var(--xw-text)')
          .fontSize(18)
          .fontWeight(650),
        hintText(
          'GXID 是群号；GID 是系统内部群 ID。私密群需要成员提供的邀请码。',
        ),
        Field('群标识类型', kind).labelPosition('top'),
        Field('群标识', group).labelPosition('top'),
        Field('邀请码', code).labelPosition('top'),
        error,
        Row(cancel, join)
          .gap(8)
          .justifyContent('flex-end'),
      ]);
  }

  private async submit(): Promise<void> {
    if (this.#busy) return;
    const value = this.#group.value.trim();
    const code = this.#code.value.trim();
    if (value === '' || code === '') {
      this.showError('请输入群标识和邀请码');
      return;
    }

    const identifier =
      this.#kind.value === 'gid'
        ? groupByGid(value)
        : groupByGxid(value);
    this.#busy = true;
    this.#join.buttonElement.disabled = true;
    const result = await this.#state.joinGroup(identifier, code);
    this.#busy = false;
    this.#join.buttonElement.disabled = false;
    if (result.ok) {
      this.#onDone();
      return;
    }
    reportError('join-group', result.error);
    this.showError('加入群聊失败，请稍后重试');
  }

  private showError(message: string): void {
    this.#error.text(message).style('opacity', '1');
  }
}

export function CreateGroupDialog(
  state: ChatState,
  onDone: () => void,
): CreateGroupDialogComponent {
  return new CreateGroupDialogComponent(state, onDone);
}

export function JoinPublicGroupDialog(
  state: ChatState,
  onDone: () => void,
): JoinPublicGroupDialogComponent {
  return new JoinPublicGroupDialogComponent(state, onDone);
}

export function JoinGroupDialog(
  state: ChatState,
  onDone: () => void,
): JoinGroupDialogComponent {
  return new JoinGroupDialogComponent(state, onDone);
}
