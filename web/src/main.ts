import { Button, Column, FontWeight, Row, Signal, Text } from './index.js';

const app = document.querySelector<HTMLElement>('#app');

if (app === null) {
  throw new Error('缺少 #app 挂载节点');
}

const count = new Signal(0);

const page = Column({ space: 20 }, () => {
  Text('计数器').fontSize(32).fontWeight(FontWeight.Bold);

  Text(() => `当前计数: ${count.value}`)
    .fontSize(24)
    .fontWeight(FontWeight.Bold);

  Row({ space: 15 }, () => {
    Button('增加').onClick(() => {
      count.update((value) => value + 1);
    });

    Button('重置').onClick(() => {
      count.value = 0;
    });
  });
})
  .padding(30)
  .width('100%');

page.mount(app);
