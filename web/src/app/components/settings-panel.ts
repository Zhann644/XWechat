import {
  Button,
  Column,
  ColumnComponent,
  FontWeight,
  Row,
  Signal,
  Text,
  type Component,
} from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import type { ChatStore } from '../store.js';
import { CONNECTION_LABELS } from '../model/index.js';
import type {
  Density,
  SettingsStore,
} from '../store/settings-store.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';
import { SearchField, type SearchFieldComponent } from './search-field.js';
import { SegmentedControl } from './segmented-control.js';
import {
  SettingRow,
  type SettingRowComponent,
} from './settings-controls.js';
import { Switch } from './switch.js';

type SettingsPageId =
  | 'notifications'
  | 'messages'
  | 'appearance'
  | 'connection'
  | 'about';

interface SettingsItemDef {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly keywords: string;
}

interface SettingsPageDef {
  readonly id: SettingsPageId;
  readonly label: string;
  readonly description: string;
  readonly items: readonly SettingsItemDef[];
}

const SETTINGS_PAGES: readonly SettingsPageDef[] = [
  {
    id: 'notifications',
    label: '通知',
    description: '控制桌面提醒和声音。',
    items: [
      {
        id: 'desktopNotifications',
        label: '桌面通知',
        description: '有新消息时显示系统通知。',
        keywords: 'desktop notification 通知 提醒',
      },
      {
        id: 'messageSound',
        label: '消息声音',
        description: '收到消息时播放提示音。',
        keywords: 'sound 声音 提示音',
      },
    ],
  },
  {
    id: 'messages',
    label: '消息',
    description: '调整消息显示和已读行为。',
    items: [
      {
        id: 'readReceipts',
        label: '已读回执',
        description: '向对方显示已读状态。',
        keywords: 'read receipt 已读 回执',
      },
    ],
  },
  {
    id: 'appearance',
    label: '外观',
    description: '控制会话和消息的视觉密度。',
    items: [
      {
        id: 'density',
        label: '消息密度',
        description: '紧凑模式会减少列表和消息间距。',
        keywords: 'density compact 密度 紧凑 外观',
      },
    ],
  },
  {
    id: 'connection',
    label: '连接',
    description: '查看当前连接并控制重连行为。',
    items: [
      {
        id: 'connectionStatus',
        label: '连接状态',
        description: '当前与消息服务的连接。',
        keywords: 'connection 连接 状态 在线 离线',
      },
      {
        id: 'autoReconnect',
        label: '自动重连',
        description: '连接断开后自动尝试恢复。',
        keywords: 'reconnect 重连 连接',
      },
    ],
  },
  {
    id: 'about',
    label: '关于',
    description: '客户端信息。',
    items: [
      {
        id: 'version',
        label: '版本',
        description: '当前客户端版本。',
        keywords: 'version 版本',
      },
      {
        id: 'client',
        label: '客户端',
        description: '当前使用的客户端。',
        keywords: 'client 客户端',
      },
    ],
  },
];

/** 设置弹窗：左侧分页导航、搜索、右侧独立滚动页面。 */
export class SettingsPanelComponent extends ColumnComponent {
  readonly #store: ChatStore;
  readonly #settings: SettingsStore;
  readonly #closeButton: AppIconButtonComponent;
  readonly #search: SearchFieldComponent;
  readonly #pagesContainer: ColumnComponent;
  readonly #results: ColumnComponent;
  readonly #pageViews = new Map<SettingsPageId, ColumnComponent>();
  readonly #navButtons = new Map<SettingsPageId, ReturnType<typeof Button>>();
  readonly #unsubscribers: Array<() => void> = [];
  readonly #resultViews: Component[] = [];
  readonly #settingRows = new Map<
    string,
    {
      readonly row: SettingRowComponent;
      readonly page: SettingsPageDef;
      readonly item: SettingsItemDef;
    }
  >();
  readonly #activePage = new Signal<SettingsPageId>('notifications');
  readonly #query = new Signal('');
  #onClose: (() => void) | null = null;

  constructor(store: ChatStore, settings: SettingsStore) {
    super();
    this.#store = store;
    this.#settings = settings;
    this.className('xw-settings-overlay is-hidden')
      .attr('data-testid', 'settings-panel')
      .attr('role', 'dialog')
      .attr('aria-modal', 'true')
      .attr('aria-label', '设置')
      .attr('aria-hidden', 'true')
      .attr('inert', '')
      .style('display', 'none');

    this.on('click', (event) => {
      if (event.target === this.element) {
        this.#onClose?.();
      }
    });

    let closeButton!: AppIconButtonComponent;
    let search!: SearchFieldComponent;
    let pagesContainer!: ColumnComponent;
    let results!: ColumnComponent;
    let nav!: ColumnComponent;
    let pagesNav!: ColumnComponent;

    this.buildChildren(() => {
      const dialog = Column({ space: 0 }, () => {
        const head = Row({ space: 8 }, () => {
          const titleGroup = Column({ space: 3 }, () => {
            Text('设置')
              .fontSize(15)
              .fontWeight(FontWeight.SemiBold)
              .className('xw-settings-title');
            Text('偏好、通知与连接').className('xw-settings-subtitle');
          });
          titleGroup.className('xw-settings-title-group');

          closeButton = AppIconButton('close', '关闭设置');
          closeButton.onClick(() => {
            this.#onClose?.();
          });
        });
        head.className('xw-settings-head');

        const layout = Row({ space: 0 }, () => {
          nav = Column({ space: 8 }, () => {
            search = SearchField('搜索设置');
            search
              .className('xw-settings-search')
              .attr('data-testid', 'settings-search');
            search.input.attr('data-testid', 'settings-search-input');
            search.onQuery((query) => {
              this.#query.value = query;
            });

            pagesNav = Column({ space: 4 }, () => {
              for (const page of SETTINGS_PAGES) {
                const button = Button(page.label);
                button
                  .className('xw-settings-page-tab')
                  .attr(
                    'data-testid',
                    `settings-page-${page.id}`,
                  );
                button.onClick(() => {
                  this.#search.clear();
                  this.#activePage.value = page.id;
                });
                this.#navButtons.set(page.id, button);
              }
            });
            pagesNav.className('xw-settings-pages-nav');
          });
          nav.className('xw-settings-nav');

          const main = Column({ space: 0 }, () => {
            pagesContainer = Column({ space: 0 });
            pagesContainer.className('xw-settings-pages');

            results = Column({ space: 0 });
            results.className('xw-settings-results');
          });
          main.className('xw-settings-main');
        });
        layout
          .className('xw-settings-layout')
          .style('align-items', 'stretch');
      });
      dialog.className('xw-settings-dialog');
    });

    this.#closeButton = closeButton;
    this.#search = search;
    this.#pagesContainer = pagesContainer;
    this.#results = results;

    withoutParent(() => {
      for (const page of SETTINGS_PAGES) {
        const view = this.buildPage(page);
        view.mount(this.#pagesContainer.element);
        this.#pageViews.set(page.id, view);
      }
    });

    this.#unsubscribers.push(
      this.#activePage.subscribe(() => {
        this.syncContent();
      }),
      this.#query.subscribe(() => {
        this.syncContent();
      }),
    );
    this.syncContent();
  }

  /** 添加关闭监听；重复调用会替换上一个监听。 */
  onClose(listener: () => void): this {
    this.#onClose = listener;
    return this;
  }

  focusCloseButton(): void {
    this.#closeButton.buttonElement.focus();
  }

  setOpen(open: boolean): void {
    if (!open) {
      const active = document.activeElement;
      if (active !== null && this.element.contains(active)) {
        (active as HTMLElement).blur();
      }
    }

    this.toggleClass('is-hidden', !open)
      .style('display', open ? 'flex' : 'none')
      .attr('aria-hidden', String(!open));

    if (open) {
      this.element.removeAttribute('inert');
      this.#search.clear();
    } else {
      this.element.setAttribute('inert', '');
    }
  }

  protected override onDispose(): void {
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
    this.#unsubscribers.length = 0;
    this.disposeResults();
    for (const view of this.#pageViews.values()) {
      view.dispose();
    }
    this.#pageViews.clear();
  }

  private buildPage(page: SettingsPageDef): ColumnComponent {
    const view = Column({ space: 0 }, () => {
      const head = Column({ space: 4 }, () => {
        Text(page.label).className('xw-settings-page-title');
        Text(page.description).className('xw-settings-page-desc');
      });
      head.className('xw-settings-page-head');

      for (const item of page.items) {
        const row = SettingRow({
          label: item.label,
          description: item.description,
          control: () => this.buildControl(item.id),
        });
        this.#settingRows.set(item.id, { row, page, item });
      }
    });
    view
      .className('xw-settings-page')
      .attr('data-testid', `settings-page-content-${page.id}`);
    return view;
  }

  private buildControl(id: string): Component {
    switch (id) {
      case 'desktopNotifications':
        return this.switchControl(
          '桌面通知',
          this.#settings.desktopNotifications,
        );
      case 'messageSound':
        return this.switchControl(
          '消息声音',
          this.#settings.messageSound,
        );
      case 'readReceipts':
        return this.switchControl(
          '已读回执',
          this.#settings.readReceipts,
        );
      case 'autoReconnect':
        return this.switchControl(
          '自动重连',
          this.#settings.autoReconnect,
        );
      case 'density':
        return this.densityControl();
      case 'connectionStatus':
        return Text(
          () => CONNECTION_LABELS[this.#store.connection.value.status],
        ).className('xw-setting-value');
      case 'version':
        return Text('0.1.0').className('xw-setting-value');
      case 'client':
        return Text('XWechat Web').className('xw-setting-value');
      default:
        return Text('—').className('xw-setting-value');
    }
  }

  private switchControl(
    label: string,
    signal: { value: boolean },
  ): ReturnType<typeof Switch> {
    const control = Switch({ label, checked: signal.value });
    control.onChange((checked) => {
      signal.value = checked;
    });
    return control;
  }

  private densityControl(): ReturnType<typeof SegmentedControl> {
    const control = SegmentedControl({
      label: '消息密度',
      value: this.#settings.density.value,
      options: [
        { value: 'comfortable', label: '舒适' },
        { value: 'compact', label: '紧凑' },
      ],
    });
    control.onChange((value) => {
      this.#settings.density.value = value as Density;
    });
    return control;
  }

  private syncContent(): void {
    const query = this.#query.value.trim().toLowerCase();
    const searching = query !== '';
    this.restoreSettingRows();
    this.disposeResults();

    this.#results.style('display', searching ? 'flex' : 'none');
    this.#pagesContainer.style(
      'display',
      searching ? 'none' : 'flex',
    );

    const active = this.#activePage.value;
    for (const [id, view] of this.#pageViews) {
      view.style('display', !searching && id === active ? 'flex' : 'none');
    }
    for (const [id, button] of this.#navButtons) {
      const selected = !searching && id === active;
      button.toggleClass('is-active', selected);
      button.attr('aria-pressed', String(selected));
    }

    if (searching) {
      this.renderResults(query);
    }
  }

  private renderResults(query: string): void {
    const matches: Array<{
      readonly page: SettingsPageDef;
      readonly item: SettingsItemDef;
    }> = [];
    for (const page of SETTINGS_PAGES) {
      for (const item of page.items) {
        const haystack =
          `${page.label} ${item.label} ${item.description} ${item.keywords}`.toLowerCase();
        if (haystack.includes(query)) {
          matches.push({ page, item });
        }
      }
    }

    const head = Column({ space: 4 }, () => {
      Text('搜索结果').className('xw-settings-page-title');
      Text(
        matches.length === 0
          ? '没有找到匹配的设置。'
          : `找到 ${matches.length} 项设置。`,
      ).className('xw-settings-page-desc');
    });
    head.className('xw-settings-page-head');
    head.mount(this.#results.element);
    this.#resultViews.push(head);

    if (matches.length === 0) {
      const empty = Text('试试“通知”“密度”或“连接”。');
      empty.className('xw-settings-empty');
      empty.mount(this.#results.element);
      this.#resultViews.push(empty);
      return;
    }

    for (const match of matches) {
      const entry = this.#settingRows.get(match.item.id);
      if (entry === undefined) continue;

      const wrapper = Column({ space: 2 });
      wrapper
        .className('xw-settings-result')
        .attr(
          'data-testid',
          `settings-result-${match.item.id}`,
        );

      const path = Text(
        `设置 / ${match.page.label} / ${match.item.label}`,
      );
      path.className('xw-settings-result-path');
      path.mount(wrapper.element);

      wrapper.element.appendChild(entry.row.element);
      entry.row.toggleClass('is-search-result', true);
      wrapper.mount(this.#results.element);
      this.#resultViews.push(wrapper);
    }
  }

  private restoreSettingRows(): void {
    for (const page of SETTINGS_PAGES) {
      const view = this.#pageViews.get(page.id);
      if (view === undefined) continue;
      for (const item of page.items) {
        const entry = this.#settingRows.get(item.id);
        if (entry === undefined) continue;
        entry.row.toggleClass('is-search-result', false);
        view.element.appendChild(entry.row.element);
      }
    }
  }

  private disposeResults(): void {
    for (const view of this.#resultViews) {
      view.dispose();
    }
    this.#resultViews.length = 0;
  }

}

export function SettingsPanel(
  store: ChatStore,
  settings: SettingsStore,
): SettingsPanelComponent {
  const panel = new SettingsPanelComponent(store, settings);
  registerChild(panel);
  return panel;
}
