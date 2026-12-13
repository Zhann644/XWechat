import { createApp } from './app/app.js';
import { installStyles } from './app/styles.js';

installStyles();

const mount = document.querySelector<HTMLElement>('#app');

if (mount === null) {
  throw new Error('缺少 #app 挂载节点');
}

createApp().mount(mount);
