import { installRegisteredStyles } from '@/core/style.js';
import { App } from '@/app/app.js';
import { installTheme } from '@/ui/theme.js';

installTheme();
installRegisteredStyles();

const target = document.querySelector<HTMLElement>('#app');
if (target) App().mount(target);
