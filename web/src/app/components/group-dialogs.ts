import {
  Button,
  Column,
  ColumnComponent,
  Input,
  Row,
  Text,
  type ButtonComponent,
  type InputComponent,
  type TextComponent,
} from '@/core/index.js';
import type { ChatState } from '@/app/state.js';

function field(label: string, control: InputComponent): ColumnComponent {
  return Column(
    Text(label)
      .color('var(--xw-text-muted)')
      .fontSize(12)
      .fontWeight(500),
    control,
  ).gap(6);
}

function formInput(placeholder: string): InputComponent {
  return Input()
    .placeholder(placeholder)
    .height(36)
    .padding('0 10px')
    .borderRadius(8)
    .fontSize(12);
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
  readonly #error: TextComponent;
  readonly #create: ButtonComponent;
  #busy = false;

  constructor(state: ChatState, onDone: () => void) {
    super();
    this.#state = state;
    this.#onDone = onDone;

    const name = formInput('群聊名称');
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
    this.#error = error;
    this.#create = create;

    this.flex(1)
      .min_height(0)
      .gap(14)
      .addChildren([
        Text('新建群聊')
          .color('var(--xw-text)')
          .fontSize(18)
          .fontWeight(650),
        Text('先创建群聊，再邀请好友加入。')
          .color('var(--xw-text-muted)')
          .fontSize(11),
        field('群聊名称', name),
        error,
        Row(cancel, create)
          .gap(8)
          .justifyContent('flex-end'),
      ]);
  }

  private async submit(): Promise<void> {
    if (this.#busy) return;
    const name = this.#name.value.trim();
    if (name === '') {
      this.showError('请输入群聊名称');
      return;
    }

    this.#busy = true;
    this.#create.buttonElement.disabled = true;
    const result = await this.#state.createGroup(name);
    this.#busy = false;
    this.#create.buttonElement.disabled = false;
    if (result.ok) {
      this.#onDone();
      return;
    }
    this.showError(result.error ?? '创建群聊失败');
  }

  private showError(message: string): void {
    this.#error.text(message).style('opacity', '1');
  }
}

export class JoinGroupDialogComponent extends ColumnComponent {
  readonly #state: ChatState;
  readonly #onDone: () => void;
  readonly #gxid: InputComponent;
  readonly #code: InputComponent;
  readonly #error: TextComponent;
  readonly #join: ButtonComponent;
  #busy = false;

  constructor(state: ChatState, onDone: () => void) {
    super();
    this.#state = state;
    this.#onDone = onDone;

    const gxid = formInput('群号 GXID');
    const code = formInput('邀请码');
    const error = errorText();
    const cancel = secondaryButton('取消');
    cancel.onClick(() => onDone());
    const join = Button('加入')
      .height(34)
      .padding('0 14px');
    join.attr('data-testid', 'join-group-submit');
    join.onClick(() => {
      void this.submit();
    });

    this.#gxid = gxid;
    this.#code = code;
    this.#error = error;
    this.#join = join;

    this.flex(1)
      .min_height(0)
      .gap(14)
      .addChildren([
        Text('加入群聊')
          .color('var(--xw-text)')
          .fontSize(18)
          .fontWeight(650),
        Text('输入群号和邀请码加入已有群聊。')
          .color('var(--xw-text-muted)')
          .fontSize(11),
        field('群号', gxid),
        field('邀请码', code),
        error,
        Row(cancel, join)
          .gap(8)
          .justifyContent('flex-end'),
      ]);
  }

  private async submit(): Promise<void> {
    if (this.#busy) return;
    const gxid = this.#gxid.value.trim();
    const code = this.#code.value.trim();
    if (gxid === '' || code === '') {
      this.showError('请输入群号和邀请码');
      return;
    }

    this.#busy = true;
    this.#join.buttonElement.disabled = true;
    const result = await this.#state.joinGroup(gxid, code);
    this.#busy = false;
    this.#join.buttonElement.disabled = false;
    if (result.ok) {
      this.#onDone();
      return;
    }
    this.showError(result.error ?? '加入群聊失败');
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

export function JoinGroupDialog(
  state: ChatState,
  onDone: () => void,
): JoinGroupDialogComponent {
  return new JoinGroupDialogComponent(state, onDone);
}
