import { Signal } from '../../signal.js';
import type { GroupTab, ModuleId, PanelId } from '../model/index.js';

/** 纯 UI 状态：当前模块、打开的弹层、群信息页签、窄屏抽屉。 */
export class UiStore {
  readonly activeModule = new Signal<ModuleId>('chats');
  readonly panel = new Signal<PanelId>('none');
  readonly groupTab = new Signal<GroupTab>('overview');
  readonly sidebarOpen = new Signal(false);

  setModule(module: ModuleId): void {
    this.activeModule.value = module;
  }

  openPanel(panel: Exclude<PanelId, 'none'>): void {
    this.panel.value = panel;
  }

  closePanel(): void {
    this.panel.value = 'none';
  }

  togglePanel(panel: Exclude<PanelId, 'none'>): void {
    this.panel.value = this.panel.value === panel ? 'none' : panel;
  }

  setGroupTab(tab: GroupTab): void {
    this.groupTab.value = tab;
  }

  setSidebarOpen(open: boolean): void {
    this.sidebarOpen.value = open;
  }
}
