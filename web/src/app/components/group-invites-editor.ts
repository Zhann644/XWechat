import { Column, ColumnComponent, Row, Text, type Component } from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { ChatStore } from '../store.js';

/** 邀请列表：展示邀请码、创建人和有效期示例。 */
export class GroupInvitesEditorComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #conversationId: string;
  readonly #content: ColumnComponent;
  readonly #views: Component[] = [];
  #error: string | null = null;

  constructor(store: ChatStore, conversationId: string) {
    super();
    this.#store = store;
    this.#conversationId = conversationId;
    this.className('xw-group-invites')
      .attr('data-testid', 'group-invites-editor');

    let content!: ColumnComponent;
    this.buildChildren(() => {
      content = Column({ space: 0 });
      content.className('xw-group-invites-content');
    });
    this.#content = content;

    void this.load();
  }

  protected override onDispose(): void {
    this.disposeViews();
  }

  private async load(): Promise<void> {
    this.render();
    const invites = await this.#store.loadGroupInvites(
      this.#conversationId,
    );
    if (this.isDisposed) return;
    if (invites === null) {
      this.#error =
        this.#store.groupAccessError.value ?? '邀请加载失败。';
    }
    this.render();
  }

  private render(): void {
    withoutParent(() => {
      this.disposeViews();
      const invites =
        this.#store.groupInvites.value[this.#conversationId];

      if (invites === undefined) {
        const loading = Text(this.#error ?? '正在加载邀请…');
        loading
          .className('xw-group-settings-state')
          .attr('data-testid', 'group-invites-loading');
        loading.mount(this.#content.element);
        this.#views.push(loading);
        return;
      }

      const head = Column({ space: 3 }, () => {
        Text('邀请').className('xw-members-title');
        Text(`${invites.length} 个邀请码`).className('xw-members-desc');
      });
      head.className('xw-members-head');
      head.mount(this.#content.element);
      this.#views.push(head);

      if (invites.length === 0) {
        const empty = Text('暂无邀请');
        empty.className('xw-group-settings-state');
        empty.mount(this.#content.element);
        this.#views.push(empty);
        return;
      }

      const list = Column({ space: 0 });
      list.className('xw-invite-list');
      list.mount(this.#content.element);
      this.#views.push(list);

      for (const invite of invites) {
        const row = Row({ space: 12 }, () => {
          const copy = Column({ space: 3 }, () => {
            Text(invite.code).className('xw-invite-code');
            Text(`由 ${invite.createdBy} 创建`).className(
              'xw-invite-meta',
            );
          });
          copy.className('xw-invite-copy');

          const expiry = Column({ space: 3 }, () => {
            Text('有效期至').className('xw-invite-expiry-label');
            Text(invite.expiresAt).className('xw-invite-expiry');
          });
          expiry.className('xw-invite-expiry-group');
        });
        row
          .className('xw-invite-row')
          .attr('data-testid', `group-invite-${invite.id}`);
        row.mount(list.element);
        this.#views.push(row);
      }
    });
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      view.dispose();
    }
    this.#views.length = 0;
  }
}

export function GroupInvitesEditor(
  store: ChatStore,
  conversationId: string,
): GroupInvitesEditorComponent {
  const editor = new GroupInvitesEditorComponent(store, conversationId);
  registerChild(editor);
  return editor;
}
