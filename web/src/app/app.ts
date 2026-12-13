import type { ColumnComponent } from '../index.js';
import { AppShell } from './components/app-shell.js';
import type { ChatGateway } from './gateway/chat-gateway.js';
import { MockChatGateway } from './gateway/mock-chat-gateway.js';
import { ChatStore } from './store.js';
import { UiStore } from './store/ui-store.js';
import { SettingsStore } from './store/settings-store.js';

/** createApp() 返回的句柄；测试和 main.ts 只依赖这一层。 */
export interface AppHandle {
  readonly component: ColumnComponent;
  readonly store: ChatStore;
  readonly ui: UiStore;
  readonly settings: SettingsStore;
  readonly ready: Promise<void>;
  readonly element: HTMLElement;
  mount(target: HTMLElement): AppHandle;
  dispose(): void;
}

export interface AppOptions {
  /** 默认使用 MockChatGateway；真实接入时替换为 RemoteChatGateway。 */
  readonly gateway?: ChatGateway;
  readonly ui?: UiStore;
  readonly settings?: SettingsStore;
}

/**
 * 组合根：只创建 gateway/store/ui 和 AppShell。
 * UI 不直接接触 gateway；真实数据层通过 ChatGateway 端口替换。
 */
export function createApp(options: AppOptions = {}): AppHandle {
  const gateway = options.gateway ?? new MockChatGateway();
  const store = new ChatStore(gateway);
  const ui = options.ui ?? new UiStore();
  const settings = options.settings ?? new SettingsStore();
  const component = AppShell(store, ui, settings);
  const ready = store.start();
  let disposed = false;

  const handle: AppHandle = {
    component,
    store,
    ui,
    settings,
    ready,
    get element() {
      return component.element;
    },
    mount(target: HTMLElement) {
      component.mount(target);
      return this;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      store.dispose();
      component.dispose();
    },
  };

  return handle;
}
