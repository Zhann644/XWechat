import { installRegisteredStyles } from './core/style.js';
import { installTheme } from './ui/theme.js';

installTheme();
installRegisteredStyles();

const target = document.querySelector<HTMLElement>('#app');
if (target !== null) {
  import('./app/app.js').then(({ createApp }) => {
    createApp().mount(target);
  });
}
