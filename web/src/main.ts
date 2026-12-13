import { HelloComponent } from './components/hello.js';

const app = document.querySelector<HTMLElement>('#app');

if (app === null) {
  throw new Error('缺少 #app 挂载节点');
}

new HelloComponent().mount(app);
