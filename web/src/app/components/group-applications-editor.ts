import { Column, ColumnComponent, Row, Text, type Component } from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { ChatStore } from '../store.js';
import { Avatar } from './avatar.js';

/** 入群申请列表：展示申请人、留言、时间和待处理状态。 */
export class GroupApplicationsEditorComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #conversationId: string;
  readonly #content: ColumnComponent;
  readonly #views: Component[] = [];
  #error: string | null = null;

  constructor(store: ChatStore, conversationId: string) {
    super();
    this.#store = store;
    this.#conversationId = conversationId;
    this.className('xw-group-applications')
      .attr('data-testid', 'group-applications-editor');

    let content!: ColumnComponent;
    this.buildChildren(() => {
      content = Column({ space: 0 });
      content.className('xw-group-applications-content');
    });
    this.#content = content;

    void this.load();
  }

  protected override onDispose(): void {
    this.disposeViews();
  }

  private async load(): Promise<void> {
    this.render();
    const applications = await this.#store.loadGroupApplications(
      this.#conversationId,
    );
    if (this.isDisposed) return;
    if (applications === null) {
      this.#error =
        this.#store.groupAccessError.value ?? '申请加载失败。';
    }
    this.render();
  }

  private render(): void {
    withoutParent(() => {
      this.disposeViews();
      const applications =
        this.#store.groupApplications.value[this.#conversationId];

      if (applications === undefined) {
        const loading = Text(this.#error ?? '正在加载申请…');
        loading
          .className('xw-group-settings-state')
          .attr('data-testid', 'group-applications-loading');
        loading.mount(this.#content.element);
        this.#views.push(loading);
        return;
      }

      const head = Column({ space: 3 }, () => {
        Text('入群申请').className('xw-members-title');
        Text(`${applications.length} 条待处理申请`).className(
          'xw-members-desc',
        );
      });
      head.className('xw-members-head');
      head.mount(this.#content.element);
      this.#views.push(head);

      if (applications.length === 0) {
        const empty = Text('暂无入群申请');
        empty.className('xw-group-settings-state');
        empty.mount(this.#content.element);
        this.#views.push(empty);
        return;
      }

      const list = Column({ space: 0 });
      list.className('xw-application-list');
      list.mount(this.#content.element);
      this.#views.push(list);

      for (const application of applications) {
        const row = Row({ space: 12 }, () => {
          Avatar(application.initials, 'sm');

          const copy = Column({ space: 3 }, () => {
            Text(application.displayName).className('xw-application-name');
            Text(application.message).className(
              'xw-application-message',
            );
          });
          copy.className('xw-application-copy');

          const meta = Column({ space: 4 }, () => {
            Text(application.createdAt).className(
              'xw-application-time',
            );
            Text('待处理').className('xw-application-badge');
          });
          meta.className('xw-application-meta');
        });
        row
          .className('xw-application-row')
          .attr(
            'data-testid',
            `group-application-${application.id}`,
          );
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

export function GroupApplicationsEditor(
  store: ChatStore,
  conversationId: string,
): GroupApplicationsEditorComponent {
  const editor = new GroupApplicationsEditorComponent(
    store,
    conversationId,
  );
  registerChild(editor);
  return editor;
}
