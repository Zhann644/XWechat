import { installRegisteredStyles } from '@/core/style.js';
import { mountRoot } from '@/app/root.js';
import { installTheme } from '@/ui/theme.js';

installTheme();
installRegisteredStyles();

const target = document.querySelector<HTMLElement>('#app');
if (target) void mountRoot(target);
