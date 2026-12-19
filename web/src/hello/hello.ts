import {
  Button,
  Column,
  Signal,
  Text,
  type ButtonComponent,
} from '@/core/index.js';
import { registerStyle } from '@/core/style.js';

/**
 * 这里是你自己的 Hello World。
 * 改这个文件即可，不需要动 main.ts。
 */
registerStyle(
  'hello',
  `
  .xw-hello {
    height: 100%;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 24px;
    background: var(--xw-bg);
  }
  .xw-hello-title {
    color: var(--xw-text);
    font-size: 30px;
    font-weight: 650;
    letter-spacing: -0.02em;
  }
  .xw-hello-count {
    color: var(--xw-text-muted);
    font-size: 13px;
  }
  .xw-hello-button {
    height: 36px;
    padding: 0 16px;
    border: 1px solid var(--xw-border-strong);
    border-radius: 10px;
    background: var(--xw-primary);
    color: var(--xw-primary-text);
    font-size: 12px;
    font-weight: 600;
  }
  `,
);

export function Hello() {
  const count = new Signal(0);
  let button!: ButtonComponent;

  const root = Column({ space: 14 }, () => {
    Text('Hello, XWechat').className('xw-hello-title');
    Text(() => `你点击了 ${count.value} 次`).className('xw-hello-count');
    button = Button('点我');
    button.className('xw-hello-button').onClick(() => {
      count.update((value) => value + 1);
    });
  });

  root.className('xw-hello');
  return root;
}
