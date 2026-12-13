import { Component } from '../component.js';

/** 最小示例元件：一个带点击计数的小卡片。 */
export class HelloComponent extends Component {
  #clicks = 0;

  protected override render(): HTMLElement {
    const card = document.createElement('section');
    card.className = 'hello';
    card.setAttribute('data-component', 'hello');

    const heading = document.createElement('h1');
    heading.textContent = 'Hello, XWechat web';

    const intro = document.createElement('p');
    intro.textContent =
      '最小 TypeScript 元件：点击按钮验证 DOM 生成、挂载与事件。';

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '点击 +1';

    const counter = document.createElement('p');
    counter.className = 'counter';

    const renderCounter = (): void => {
      counter.textContent = `已点击 ${this.#clicks} 次`;
    };

    button.addEventListener('click', () => {
      this.#clicks += 1;
      renderCounter();
    });

    renderCounter();
    card.append(heading, intro, button, counter);
    return card;
  }
}
