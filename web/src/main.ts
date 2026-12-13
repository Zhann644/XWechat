import { Component } from './component.js';
import { Button } from './components/button.js';
import { Input } from './components/input.js';
import { Text } from './components/text.js';

const app = document.querySelector<HTMLElement>('#app');

if (app === null) {
  throw new Error('缺少 #app 挂载节点');
}

const message = new Text({
  tag: 'p',
  className: 'demo-message',
  text: '输入名字后点击按钮。',
});

const nameInput = new Input({
  placeholder: '输入名字',
  onInput: () => {
    message.text = '输入名字后点击按钮。';
  },
});

const greetingButton = new Button({
  label: '打招呼',
  className: 'primary',
  onClick: () => {
    const name = nameInput.value.trim();
    message.text = name === '' ? '请先输入名字。' : `你好，${name}！`;
  },
});

const page = new Component({
  tag: 'section',
  attributes: { class: 'demo-card' },
  children: [
    new Text({ tag: 'h1', text: 'XWechat Web 元件示例' }),
    new Text({
      tag: 'p',
      text: '声明式组合 Text、Input 和 Button，事件由元件生命周期管理。',
    }),
    nameInput,
    greetingButton,
    message,
  ],
});

page.mount(app);
