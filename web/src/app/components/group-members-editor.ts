import {
  Column,
  ColumnComponent,
  Row,
  Signal,
  Text,
  type Component,
} from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import {
  groupRoleLabel,
  type GroupMember,
  type GroupRolesSettings,
  type GroupRoleDefinition,
} from '../model/index.js';
import type { ChatStore } from '../store.js';
import { Avatar } from './avatar.js';
import { Dropdown } from './dropdown.js';

function sortMembers(
  members: readonly GroupMember[],
  roles: GroupRolesSettings,
): readonly GroupMember[] {
  return [...members].sort((a, b) => {
    if (a.role === 'owner') return -1;
    if (b.role === 'owner') return 1;
    const rankA = roles.roles[a.role]?.rank ?? 0;
    const rankB = roles.roles[b.role]?.rank ?? 0;
    if (rankA !== rankB) return rankB - rankA;
    return a.displayName.localeCompare(b.displayName);
  });
}

/** 成员列表：展示成员当前角色，并允许直接赋予角色。 */
export class GroupMembersEditorComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #conversationId: string;
  readonly #content: ColumnComponent;
  readonly #status = new Signal('');
  readonly #unsubscribers: Array<() => void> = [];
  readonly #views: Component[] = [];
  readonly #saving = new Set<string>();
  #error: string | null = null;

  constructor(store: ChatStore, conversationId: string) {
    super();
    this.#store = store;
    this.#conversationId = conversationId;
    this.className('xw-group-members')
      .attr('data-testid', 'group-members-editor');

    let content!: ColumnComponent;
    this.buildChildren(() => {
      content = Column({ space: 0 });
      content.className('xw-group-members-content');
    });
    this.#content = content;

    this.#unsubscribers.push(
      store.auth.subscribe(() => {
        this.render();
      }),
      store.connection.subscribe(() => {
        this.render();
      }),
      store.groupMembers.subscribe(() => {
        this.render();
      }),
      store.groupRoles.subscribe(() => {
        this.render();
      }),
    );
    void this.load();
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
    this.disposeViews();
  }

  private async load(): Promise<void> {
    this.#status.value = '';
    this.#error = null;
    this.render();

    const [members, roles] = await Promise.all([
      this.#store.loadGroupMembers(this.#conversationId),
      this.#store.loadGroupRoles(this.#conversationId),
    ]);
    if (this.isDisposed) return;
    if (members === null) {
      this.#error =
        this.#store.groupMembersError.value ?? '成员加载失败。';
    }
    if (roles === null) {
      this.#error =
        this.#store.groupRolesError.value ?? '角色加载失败。';
    }
    this.render();
  }

  private render(): void {
    withoutParent(() => {
      this.disposeViews();

      const members =
        this.#store.groupMembers.value[this.#conversationId];
      const roles =
        this.#store.groupRoles.value[this.#conversationId];

      if (members === undefined || roles === undefined) {
        const loading = Text(
          this.#error ?? '正在加载成员…',
        );
        loading
          .className('xw-group-settings-state')
          .attr('data-testid', 'group-members-loading');
        loading.mount(this.#content.element);
        this.#views.push(loading);
        return;
      }

      const head = Column({ space: 3 }, () => {
        Text('成员').className('xw-members-title');
        Text(`${members.length} 位成员`).className('xw-members-desc');
      });
      head.className('xw-members-head');
      head.mount(this.#content.element);
      this.#views.push(head);

      const list = Column({ space: 2 });
      list.className('xw-members-list');
      list.mount(this.#content.element);
      this.#views.push(list);

      const canWrite = this.#store.canWrite;
      for (const member of sortMembers(members, roles)) {
        const row = Row({ space: 12 }, () => {
          Avatar(member.initials, 'sm');

          const copy = Column({ space: 2 }, () => {
            Text(member.displayName).className('xw-member-name');
            Text(groupRoleLabel(member.role)).className(
              'xw-member-role-label',
            );
          });
          copy.className('xw-member-copy');

          if (member.role === 'owner') {
            Text('群主').className('xw-member-lock');
          } else {
            const options = memberRoleOptions(roles, member.role);
            const selector = Dropdown({
              label: `${member.displayName} 的角色`,
              value: member.role,
              testId: `member-role-${member.userId}`,
              options: options.map(([name]) => ({
                value: name,
                label: groupRoleLabel(name),
              })),
            });
            selector.className('xw-member-role-select');
            selector.setDisabled(
              !canWrite || this.#saving.has(member.userId),
            );
            selector.onChange((role) => {
              void this.changeRole(member.userId, role);
            });
          }
        });
        row
          .className('xw-member-row')
          .attr('data-testid', `group-member-${member.userId}`);
        row.mount(list.element);
        this.#views.push(row);
      }

      const status = Text(() => this.#status.value);
      status.className('xw-members-status');
      status.mount(this.#content.element);
      this.#views.push(status);

      if (!canWrite) {
        this.#status.value = this.#store.writeBlockedReason.replace(
          '操作',
          '修改成员角色',
        );
      } else if (this.#error !== null) {
        this.#status.value = this.#error;
      }
    });
  }

  private async changeRole(userId: string, role: string): Promise<void> {
    this.#saving.add(userId);
    this.#error = null;
    this.render();
    const saved = await this.#store.updateMemberRole(
      this.#conversationId,
      userId,
      role,
    );
    this.#saving.delete(userId);
    if (this.isDisposed) return;
    if (saved === null) {
      this.#error =
        this.#store.groupMembersError.value ?? '角色更新失败。';
    } else {
      this.#status.value = '角色已更新';
    }
    this.render();
  }

  private disposeViews(): void {
    for (const view of this.#views) {
      view.dispose();
    }
    this.#views.length = 0;
  }
}

function memberRoleOptions(
  roles: GroupRolesSettings,
  current: string,
): Array<[string, GroupRoleDefinition]> {
  return Object.entries(roles.roles)
    .filter(
      ([name]) =>
        name !== 'owner' &&
        name !== roles.nonMemberRole &&
        (name === current || roles.roles[name] !== undefined),
    )
    .sort(([, a], [, b]) => b.rank - a.rank);
}

export function GroupMembersEditor(
  store: ChatStore,
  conversationId: string,
): GroupMembersEditorComponent {
  const editor = new GroupMembersEditorComponent(store, conversationId);
  registerChild(editor);
  return editor;
}
