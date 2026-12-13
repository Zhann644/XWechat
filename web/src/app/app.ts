import type { ColumnComponent } from '../index.js';
import { AppShell } from './components/app-shell.js';
import { ChatStore } from './store.js';

/** createApp() 返回的句柄；测试和 main.ts 只依赖这一层。 */
export interface AppHandle {
  readonly component: ColumnComponent;
  readonly store: ChatStore;
  readonly element: HTMLElement;
  mount(target: HTMLElement): AppHandle;
  dispose(): void;
}

export interface AppOptions {
  /** 允许测试注入独立 store；不传时使用本地 mock 数据。 */
  readonly store?: ChatStore;
}

/**
 * 组合根：只创建 store 和 AppShell，不在这里写布局、class、事件或渲染逻辑。
 * 具体区域和可复用条目都在 app/components/ 下各自封装。
 */
export function createApp(options: AppOptions = {}): AppHandle {
  const store = options.store ?? new ChatStore();
  const component = AppShell(store);
  let disposed = false;

  const handle: AppHandle = {
    component,
    store,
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
      component.dispose();
    },
  };

  return handle;
}
