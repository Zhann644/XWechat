import { Button, Column, FontWeight, Row, Text } from './index.js';

const app = document.querySelector<HTMLElement>('#app');

if (app === null) {
  throw new Error('缺少 #app 挂载节点');
}

let count = 0;

const page = Column({ space: 20 }, () => {
  Text('计数器').fontSize(32).fontWeight(FontWeight.Bold);

  const countText = Text(`当前计数: ${count}`)
    .fontSize(24)
    .fontWeight(FontWeight.Bold);

  Row({ space: 15 }, () => {
    Button('增加').onClick(() => {
      count += 1;
      countText.text(`当前计数: ${count}`);
    });

    Button('重置').onClick(() => {
      count = 0;
      countText.text(`当前计数: ${count}`);
    });
  });
})
  .padding(30)
  .width('100%');

page.mount(app);
