import { installRegisteredStyles } from '@/core/style.js';
import { Hello } from '@/hello/hello.js';
import { installTheme } from '@/ui/theme.js';

installTheme();
installRegisteredStyles();

const target = document.querySelector<HTMLElement>('#app');
if (target !== null) {
  Hello().mount(target);
}
