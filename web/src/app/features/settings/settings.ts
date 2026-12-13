import {
  Column,
  ColumnComponent,
  Row,
  Text,
  type Component,
} from '../../../core/index.js';
import { withoutParent } from '../../../core/component.js';
import { registerStyle } from '../../../core/style.js';
import type { SettingsPageId } from '../../model/index.js';
import type { SettingsStore } from '../../stores/settings.js';
import {
  DialogHeader,
  ModalFrame,
  type ModalFrameComponent,
} from '../../ui/primitives.js';
import {
  SearchField,
  Segmented,
  SettingRow,
  Switch,
  type SearchFieldComponent,
} from '../../ui/controls.js';
import { Button } from '../../../core/index.js';

interface PageMeta {
  readonly id: SettingsPageId;
  readonly label: string;
  readonly title: string;
  readonly description: string;
}
interface SettingDefinition {
  readonly id: string;
  readonly page: SettingsPageId;
  readonly label: string;
  readonly description: string;
  readonly keywords: readonly string[];
  readonly control: () => Component;
}

const PAGES: readonly PageMeta[] = [
  { id: 'notifications', label: '通知', title: '通知', description: '控制桌面提醒和声音。' },
  { id: 'messages', label: '消息', title: '消息', description: '消息阅读和回执。' },
  { id: 'appearance', label: '外观', title: '外观', description: '密度和界面显示。' },
  { id: 'connection', label: '连接', title: '连接', description: '断线重连和网络状态。' },
  { id: 'about', label: '关于', title: '关于', description: '客户端版本和构建信息。' },
];

registerStyle('settings', `
  .xw-settings-body { flex: 1 1 auto; min-height: 0; display: flex; align-items: stretch; }
  .xw-settings-nav { width: 210px; flex: 0 0 210px; min-height: 0; gap: 10px; padding: 14px 10px; border-right: 1px solid var(--xw-border); background: var(--xw-panel); }
  .xw-settings-nav-list { gap: 2px; }
  .xw-settings-page { width: 100%; height: 32px; justify-content: flex-start; padding: 0 10px; border-radius: 8px; color: var(--xw-text-muted); font-size: 12px; }
  .xw-settings-page:hover { background: var(--xw-hover); color: var(--xw-text); }
  .xw-settings-page.is-active { background: var(--xw-active); color: var(--xw-text); }
  .xw-settings-content { flex: 1 1 auto; min-width: 0; min-height: 0; overflow-y: auto; }
  .xw-settings-page-head { padding: 20px 24px 4px; }
  .xw-settings-page-title { color: var(--xw-text); font-size: 16px; font-weight: 600; }
  .xw-settings-page-desc { color: var(--xw-text-faint); font-size: 11px; line-height: 1.6; }
  .xw-settings-page-body { padding: 4px 24px 24px; }
  .xw-settings-search-path { padding-top: 6px; color: var(--xw-text-faint); font-size: 10px; }
  .xw-settings-result { padding: 6px 0; border-bottom: 1px solid var(--xw-border); }
  .xw-settings-result:last-child { border-bottom: 0; }
  .xw-settings-result .xw-setting-row { border-bottom: 0; padding: 6px 0; }
  .xw-settings-empty { padding: 28px 0; color: var(--xw-text-faint); font-size: 12px; }
  @media (max-width: 860px) {
    .xw-settings-body { flex-direction: column; }
    .xw-settings-nav { width: 100%; flex: 0 0 auto; border-right: 0; border-bottom: 1px solid var(--xw-border); }
    .xw-settings-nav-list { flex-direction: row; overflow-x: auto; }
    .xw-settings-page { width: auto; flex: 0 0 auto; }
  }
`);

export class SettingsModalComponent {
  readonly frame: ModalFrameComponent;
  readonly #settings: SettingsStore;
  readonly #content: ColumnComponent;
  readonly #pageButtons = new Map<SettingsPageId, ReturnType<typeof Button>>();
  readonly #definitions: readonly SettingDefinition[];
  readonly #views: Component[] = [];
  #page: SettingsPageId = 'notifications';
  #onClose: (() => void) | null = null;

  constructor(settings: SettingsStore) {
    this.#settings = settings;
    this.frame = ModalFrame({ label: '设置', testId: 'settings-modal', size: 'lg' });
    let header!: ReturnType<typeof DialogHeader>;
    let content!: ColumnComponent;
    let search!: SearchFieldComponent;
    this.#definitions = this.buildDefinitions();

    this.frame.append(() => {
      header = DialogHeader({ title: '设置', subtitle: '偏好只保存在当前客户端', closeLabel: '关闭设置', onClose: () => this.close() });
      const body = Row({ space: 0 }, () => {
        const nav = Column({ space: 10 }, () => {
          search = SearchField('搜索设置');
          search.onQuery((value) => { this.#query = value.trim(); this.render(); });
          const list = Column({ space: 2 }, () => {
            for (const page of PAGES) {
              const button = Button(page.label);
              button.className('xw-settings-page').attr('data-testid', `settings-page-${page.id}`);
              button.onClick(() => { this.#page = page.id; this.#query = ''; search.clear(); this.syncPages(); this.render(); });
              this.#pageButtons.set(page.id, button);
            }
          });
          list.className('xw-settings-nav-list');
        });
        nav.className('xw-settings-nav');
        content = Column({ space: 0 });
        content.className('xw-settings-content xw-scroll');
      });
      body.className('xw-settings-body');
    });
    this.#content = content;
    this.frame.setCloseButton(header.closeButton);
    this.syncPages();
    this.render();
  }

  #query = '';

  setOpen(open: boolean): void { this.frame.setOpen(open); if (open) this.frame.focusCloseButton(); if (open) this.render(); }
  focusCloseButton(): void { this.frame.focusCloseButton(); }
  onClose(listener: () => void): this { this.#onClose = listener; this.frame.onClose(() => this.close()); return this; }
  get element(): HTMLElement { return this.frame.element; }
  mount(target: HTMLElement): this { this.frame.mount(target); return this; }
  dispose(): void { for (const view of this.#views) view.dispose(); this.#views.length = 0; this.frame.dispose(); }

  private close(): void { this.#onClose?.(); }
  private syncPages(): void { for (const [id, button] of this.#pageButtons) { button.toggleClass('is-active', id === this.#page); } }
  private render(): void {
    withoutParent(() => {
      for (const view of this.#views) view.dispose();
      this.#views.length = 0;
      const page = PAGES.find((item) => item.id === this.#page) ?? PAGES[0];
      if (page === undefined) return;
      const query = this.#query;
      const definitions = query === '' ? this.#definitions.filter((item) => item.page === this.#page) : this.#definitions.filter((item) => {
        const haystack = [item.label, item.description, ...item.keywords, page.label].join(' ').toLowerCase();
        return haystack.includes(query.toLowerCase());
      });
      const head = Column({ space: 3 }, () => {
        Text(query === '' ? page.title : '搜索结果').className('xw-settings-page-title');
        Text(query === '' ? page.description : `${definitions.length} 个匹配项`, ).className('xw-settings-page-desc');
      });
      head.className('xw-settings-page-head'); head.mount(this.#content.element); this.#views.push(head);
      const body = Column({ space: 0 });
      body.className('xw-settings-page-body'); body.mount(this.#content.element); this.#views.push(body);
      if (definitions.length === 0) {
        const empty = Text('没有找到匹配的设置'); empty.className('xw-settings-empty'); empty.mount(body.element); this.#views.push(empty); return;
      }
      for (const definition of definitions) {
        if (query !== '') {
          const result = Column({ space: 0 }, () => {
            const pathPage = PAGES.find((item) => item.id === definition.page);
            Text(`设置 / ${pathPage?.label ?? definition.page}`).className('xw-settings-search-path');
          });
          result.className('xw-settings-result');
          result.addChild(SettingRow({ label: definition.label, description: definition.description, control: definition.control }));
          result.mount(body.element); this.#views.push(result);
        } else {
          body.addChild(SettingRow({ label: definition.label, description: definition.description, control: definition.control }));
        }
      }
    });
  }

  private buildDefinitions(): readonly SettingDefinition[] {
    return [
      { id: 'desktop', page: 'notifications', label: '桌面通知', description: '收到新消息时显示桌面提醒。', keywords: ['通知', '提醒', 'desktop'], control: () => {
        const control = Switch({ label: '桌面通知', checked: this.#settings.desktopNotifications.value });
        control.onChange((checked) => { this.#settings.desktopNotifications.value = checked; });
        return control;
      } },
      { id: 'sound', page: 'notifications', label: '消息声音', description: '新消息到达时播放提示音。', keywords: ['声音', '提示音', 'sound'], control: () => {
        const control = Switch({ label: '消息声音', checked: this.#settings.messageSound.value });
        control.onChange((checked) => { this.#settings.messageSound.value = checked; });
        return control;
      } },
      { id: 'receipts', page: 'messages', label: '已读回执', description: '向对方显示消息已读状态。', keywords: ['已读', '回执', 'receipt'], control: () => {
        const control = Switch({ label: '已读回执', checked: this.#settings.readReceipts.value });
        control.onChange((checked) => { this.#settings.readReceipts.value = checked; });
        return control;
      } },
      { id: 'density', page: 'appearance', label: '界面密度', description: '紧凑模式会减少列表间距。', keywords: ['密度', '紧凑', '显示'], control: () => {
        const control = Segmented({ label: '界面密度', value: this.#settings.density.value, options: [{ value: 'comfortable', label: '舒适' }, { value: 'compact', label: '紧凑' }] });
        control.onChange((value) => { this.#settings.density.value = value === 'compact' ? 'compact' : 'comfortable'; });
        return control;
      } },
      { id: 'reconnect', page: 'connection', label: '自动重连', description: '断线后尝试恢复连接。', keywords: ['连接', '重连', '网络'], control: () => {
        const control = Switch({ label: '自动重连', checked: this.#settings.autoReconnect.value });
        control.onChange((checked) => { this.#settings.autoReconnect.value = checked; });
        return control;
      } },
      { id: 'version', page: 'about', label: '客户端版本', description: 'XWechat Web 0.1.0 · 单文件构建', keywords: ['版本', '构建', 'about'], control: () => Text('0.1.0').className('xw-setting-desc') },
    ];
  }
}

export function SettingsModal(settings: SettingsStore): SettingsModalComponent {
  return new SettingsModalComponent(settings);
}
