import { installRegisteredStyles } from '@/core/style.js';
import { App } from '@/app/app.js';
import { createBackendState } from '@/app/backend/bootstrap.js';
import { installTheme } from '@/ui/theme.js';

installTheme();
installRegisteredStyles();

const target = document.querySelector<HTMLElement>('#app');
if (target) {
  const state = createBackendState();
  App(state).mount(target);
  void state.initialize();
}
