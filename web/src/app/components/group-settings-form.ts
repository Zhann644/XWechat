import {
  Button,
  Column,
  ColumnComponent,
  Input,
  InputComponent,
  Row,
  Signal,
  Text,
  type Component,
} from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { GroupSettings } from '../model/index.js';
import type { ChatStore } from '../store.js';
import {
  SegmentedControl,
  type SegmentedControlComponent,
} from './segmented-control.js';
import { SettingRow, SettingsSection } from './settings-controls.js';

/**
 * 群设置编辑页：群名、群号和可见性。
 * 角色权限在“角色权限”页签单独编辑。
 */
export class GroupSettingsFormComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #conversationId: string;
  readonly #content: ColumnComponent;
  readonly #status = new Signal('');
  readonly #unsubscribers: Array<() => void> = [];
  #views: Component[] = [];

  #original: GroupSettings | null = null;
  #draft: GroupSettings | null = null;
  #nameInput: InputComponent | null = null;
  #gxidInput: InputComponent | null = null;
  #visibility: SegmentedControlComponent | null = null;
  #saveButton: ReturnType<typeof Button> | null = null;
  #cancelButton: ReturnType<typeof Button> | null = null;

  #saving = false;
  #loaded = false;
  #error: string | null = null;
  #saved = false;
  #requestId = 0;

  constructor(store: ChatStore, conversationId: string) {
    super();
    this.#store = store;
    this.#conversationId = conversationId;
    this.className('xw-group-settings')
      .attr('data-testid', 'group-settings');

    let content!: ColumnComponent;
    this.buildChildren(() => {
      content = Column({ space: 0 });
      content.className('xw-group-settings-content');
    });
    this.#content = content;

    this.#unsubscribers.push(
      store.auth.subscribe(() => {
        this.syncActions();
      }),
      store.connection.subscribe(() => {
        this.syncActions();
      }),
    );
    void this.load();
  }

  protected override onDispose(): void {
    this.#requestId += 1;
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
    this.disposeViews();
  }

  private async load(): Promise<void> {
    const requestId = this.#requestId + 1;
    this.#requestId = requestId;
    this.#loaded = false;
    this.#error = null;
    this.renderLoading();

    const settings = await this.#store.loadGroupSettings(
      this.#conversationId,
    );
    if (this.isDisposed || requestId !== this.#requestId) {
      return;
    }
    if (settings === null) {
      this.#error =
        this.#store.groupSettingsError.value ?? '群设置加载失败。';
      this.renderError();
      return;
    }

    this.#original = { ...settings };
    this.#draft = { ...settings };
    this.#loaded = true;
    this.renderForm();
  }

  private renderLoading(): void {
    withoutParent(() => {
      this.disposeViews();
      const loading = Text('正在加载群设置…');
      loading
        .className('xw-group-settings-state')
        .attr('data-testid', 'group-settings-loading');
      loading.mount(this.#content.element);
      this.#views.push(loading);
    });
  }

  private renderError(): void {
    withoutParent(() => {
      this.disposeViews();
      const view = Column({ space: 8 }, () => {
        Text('群设置加载失败').className('xw-group-settings-state-title');
        Text(this.#error ?? '请稍后重试。').className(
          'xw-group-settings-state-desc',
        );
        const retry = Button('重试');
        retry.className('xw-group-settings-retry');
        retry.onClick(() => {
          void this.load();
        });
      });
      view
        .className('xw-group-settings-state-box')
        .attr('data-testid', 'group-settings-error');
      view.mount(this.#content.element);
      this.#views.push(view);
    });
  }

  private renderForm(): void {
    const original = this.#original;
    if (original === null) {
      return;
    }

    withoutParent(() => {
      this.disposeViews();
      this.#nameInput = null;
      this.#gxidInput = null;
      this.#visibility = null;
      this.#saveButton = null;
      this.#cancelButton = null;

      const view = Column({ space: 0 }, () => {
        SettingsSection(
          '基本信息',
          '群名称和群号会显示在群资料中。',
          () => {
            SettingRow({
              label: '群名称',
              description: '不能为空。',
              stacked: true,
              control: () => {
                const input = Input({
                  placeholder: '群名称',
                  value: original.name,
                });
                input
                  .className('xw-form-input')
                  .attr('data-testid', 'group-settings-name');
                input.onInput(() => {
                  this.updateDraft({ name: input.value });
                });
                this.#nameInput = input;
                return input;
              },
            });

            SettingRow({
              label: '群号',
              description: '留空表示不设置；非空时至少 11 个字符。',
              stacked: true,
              control: () => {
                const input = Input({
                  placeholder: '群号',
                  value: original.gxid,
                });
                input
                  .className('xw-form-input')
                  .attr('data-testid', 'group-settings-gxid');
                input.onInput(() => {
                  this.updateDraft({ gxid: input.value });
                });
                this.#gxidInput = input;
                return input;
              },
            });
          },
        );

        SettingsSection(
          '可见性',
          '公开群会出现在群目录中。',
          () => {
            SettingRow({
              label: '可见性',
              description: '控制其他用户能否发现这个群。',
              control: () => {
                const control = SegmentedControl({
                  label: '群可见性',
                  value: original.visibility,
                  options: [
                    { value: 'private', label: '私有' },
                    { value: 'public', label: '公开' },
                  ],
                });
                control
                  .attr('data-testid', 'group-settings-visibility')
                  .onChange((value) => {
                    this.updateDraft({
                      visibility: value as GroupSettings['visibility'],
                    });
                  });
                this.#visibility = control;
                return control;
              },
            });
          },
        );

        const footer = Row({ space: 10 }, () => {
          Text(() => this.#status.value).className(
            'xw-group-settings-status',
          );

          const cancel = Button('取消');
          cancel
            .className('xw-group-settings-cancel')
            .attr('data-testid', 'group-settings-cancel');
          cancel.onClick(() => {
            this.cancel();
          });
          this.#cancelButton = cancel;

          const save = Button('保存');
          save
            .className('xw-group-settings-save')
            .attr('data-testid', 'group-settings-save');
          save.onClick(() => {
            void this.save();
          });
          this.#saveButton = save;
        });
        footer.className('xw-group-settings-actions');
      });

      view.className('xw-group-settings-form');
      view.mount(this.#content.element);
      this.#views.push(view);
    });

    this.syncActions();
  }

  private updateDraft(patch: Partial<GroupSettings>): void {
    if (this.#draft === null) {
      return;
    }
    this.#draft = { ...this.#draft, ...patch };
    this.#saved = false;
    this.#error = null;
    this.syncActions();
  }

  private isDirty(): boolean {
    const draft = this.#draft;
    const original = this.#original;
    if (draft === null || original === null) {
      return false;
    }
    return (
      draft.name !== original.name ||
      draft.gxid !== original.gxid ||
      draft.visibility !== original.visibility
    );
  }

  private syncActions(): void {
    if (!this.#loaded || this.#draft === null) {
      return;
    }

    const canWrite = this.#store.canWrite;
    const disabled = !canWrite || this.#saving;
    if (this.#nameInput !== null) {
      this.#nameInput.inputElement.disabled = disabled;
    }
    if (this.#gxidInput !== null) {
      this.#gxidInput.inputElement.disabled = disabled;
    }
    this.#visibility?.setDisabled(disabled);

    const dirty = this.isDirty();
    if (this.#saveButton !== null) {
      this.#saveButton.buttonElement.disabled = disabled || !dirty;
    }
    if (this.#cancelButton !== null) {
      this.#cancelButton.buttonElement.disabled = this.#saving || !dirty;
    }

    if (!canWrite) {
      this.#status.value = this.#store.writeBlockedReason.replace(
        '操作',
        '修改群设置',
      );
    } else if (this.#saving) {
      this.#status.value = '保存中…';
    } else if (this.#error !== null) {
      this.#status.value = this.#error;
    } else if (dirty) {
      this.#status.value = '有未保存的修改';
    } else if (this.#saved) {
      this.#status.value = '已保存';
    } else {
      this.#status.value = '';
    }
  }

  private cancel(): void {
    const original = this.#original;
    if (original === null || this.#saving) {
      return;
    }
    this.#draft = { ...original };
    this.#error = null;
    this.#saved = false;
    if (this.#nameInput !== null) {
      this.#nameInput.value = original.name;
    }
    if (this.#gxidInput !== null) {
      this.#gxidInput.value = original.gxid;
    }
    this.#visibility?.setValue(original.visibility);
    this.syncActions();
  }

  private async save(): Promise<void> {
    const draft = this.#draft;
    if (draft === null || this.#saving) {
      return;
    }

    const name = draft.name.trim();
    if (name === '') {
      this.#error = '群名称不能为空。';
      this.#nameInput?.inputElement.focus();
      this.syncActions();
      return;
    }
    const gxid = draft.gxid.trim();
    if (gxid !== '' && gxid.length < 11) {
      this.#error = '群号至少需要 11 个字符。';
      this.#gxidInput?.inputElement.focus();
      this.syncActions();
      return;
    }

    this.#saving = true;
    this.#error = null;
    this.syncActions();

    const saved = await this.#store.saveGroupSettings(
      this.#conversationId,
      { ...draft, name, gxid },
    );
    if (this.isDisposed) {
      return;
    }
    this.#saving = false;

    if (saved === null) {
      this.#error =
        this.#store.groupSettingsError.value ?? '保存失败，请重试。';
      this.syncActions();
      return;
    }

    this.#original = { ...saved };
    this.#draft = { ...saved };
    this.#saved = true;
    if (this.#nameInput !== null) {
      this.#nameInput.value = saved.name;
    }
    if (this.#gxidInput !== null) {
      this.#gxidInput.value = saved.gxid;
    }
    this.#visibility?.setValue(saved.visibility);
    this.syncActions();
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      view.dispose();
    }
    this.#views = [];
  }
}

export function GroupSettingsForm(
  store: ChatStore,
  conversationId: string,
): GroupSettingsFormComponent {
  const form = new GroupSettingsFormComponent(store, conversationId);
  registerChild(form);
  return form;
}
