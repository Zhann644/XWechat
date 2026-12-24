import {
  Column,
  Modal,
  Spinner,
  Text,
  type ColumnComponent,
  type Component,
  type ModalComponent,
} from '@/core/index.js';
import { App } from '@/app/app.js';
import { createBackendState } from '@/app/backend/bootstrap.js';
import { Login } from '@/app/components/login.js';

function BootScreen(): ColumnComponent {
  return Column(
    Spinner().size(28),
    Text('正在检查登录状态...')
      .color('var(--xw-text-muted)')
      .fontSize(12),
  )
    .width('100%')
    .height('100%')
    .alignItems('center')
    .justifyContent('center')
    .gap(12)
    .background('var(--xw-bg)');
}

export async function mountRoot(target: HTMLElement): Promise<void> {
  const state = createBackendState();
  const boot = BootScreen();
  boot.mount(target);
  await state.initialize();
  boot.dispose();

  const auth = state.auth;
  if (auth === undefined) {
    App(state).mount(target);
    return;
  }

  let app: Component | undefined;
  let loginModal: ModalComponent | undefined;

  const mountApp = (): void => {
    if (app !== undefined) return;
    app = App(state);
    app.mount(target);
  };

  const openLogin = (): void => {
    if (loginModal !== undefined) return;
    const login = Login(auth);
    loginModal = Modal(login)
      .panelWidth(680)
      .panelHeight(560)
      .contentPadding(0)
      .showClose(false)
      .closeOnEscape(false);
  };

  const sync = (): void => {
    if (auth.session.value !== undefined) {
      if (loginModal !== undefined) {
        loginModal.close();
        loginModal = undefined;
      }
      mountApp();
      return;
    }
    if (app !== undefined) {
      app.dispose();
      app = undefined;
    }
    openLogin();
  };

  auth.session.subscribe(sync);
  sync();
}
