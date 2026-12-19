import {
  Button,
  Text,
  Column,
  Row,
  Empty,
  Signal,
  type Component,
  registerStyle,
} from '@/core/index.js';

registerStyle(
  'hello',
  `
  .xw-hello-title {
    font-size: 25px;
  }
  `,
);

export function App(): Component {
  const count: Signal<number> = new Signal(0);

  return Row(
    Column(
      Text('Hello World').className('xw-hello-title'),
      Empty().height(10),
      Text(() => `Count: ${count.value}`),
      Empty().height(20),
      Button('+1').onClick(() => {
        count.value += 1;
      }),
    )
      .min_width(300)
      .min_height(200)
      .center(),
  )
    .width('100%')
    .height('100%')
    .center();
}
