import type { ColumnComponent } from '../core/index.js';
import { MockChatGateway } from './gateway/mock-chat-gateway.js';
import { AppController } from './controller.js';
import { AppShell } from './features/shell/shell.js';

export interface AppHandle {
  readonly component: ColumnComponent;
  readonly controller: AppController;
  readonly ready: Promise<void>;
  readonly element: HTMLElement;
  mount(target: HTMLElement): AppHandle;
  dispose(): void;
}

export function createApp(): AppHandle {
  const gateway = new MockChatGateway();
  const controller = new AppController(gateway);
  const component = AppShell(controller);
  const ready = controller.start();
  let disposed = false;
  return {
    component,
    controller,
    ready,
    get element() { return component.element; },
    mount(target) { component.mount(target); return this; },
    dispose() {
      if (disposed) return;
      disposed = true;
      controller.dispose();
      component.dispose();
    },
  };
}
