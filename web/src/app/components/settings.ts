import {
  Checkbox,
  Column,
  Dropdown,
  Input,
  Row,
  Switch,
  Tabs,
  Text,
  type ColumnComponent,
  type Component,
} from '@/core/index.js';

const SETTINGS_TABS = [
  '通用',
  '外观',
  '通知',
  '快捷键',
  '存储',
  '网络',
  '账号',
  '隐私',
  '插件',
  '更新',
  '关于',
  '实验',
] as const;

const SETTINGS_LINES = Array.from(
  { length: 18 },
  (_, index) =>
    `第 ${index + 1} 行：这里是一段用于测试滚动的设置说明，内容足够长时可以滚动查看。`,
).join('\n\n');

function field(
  label: string,
  control: Component,
): ColumnComponent {
  return Column(
    Text(label)
      .color('var(--xw-text-muted)')
      .fontSize(11)
      .fontWeight(500),
    control,
  ).gap(6);
}

export function Settings(): ColumnComponent {
  const title = Text('设置')
    .color('var(--xw-text)')
    .fontSize(16)
    .fontWeight(600);

  const controls = Column(
    field(
      '设备名称',
      Input()
        .placeholder('输入设备名称')
        .height(34)
        .padding('0 10px')
        .borderRadius(8)
        .fontSize(12),
    ),
    field(
      '主题',
      Dropdown()
        .placeholder('选择主题')
        .item('深色', 'dark')
        .item('浅色', 'light'),
    ),
    Row(
      Checkbox(),
      Text('记住登录状态').color('var(--xw-text)').fontSize(12),
    ).gap(8),
    Row(
      Switch(),
      Text('启用通知').color('var(--xw-text)').fontSize(12),
    ).gap(8),
  ).gap(14);

  const tabs = Tabs().tab('控件', controls);
  for (const label of SETTINGS_TABS)
    tabs.tab(
      label,
      Text(`${label}\n\n${SETTINGS_LINES}`)
        .color('var(--xw-text-muted)')
        .fontSize(12)
        .lineHeight(1.7)
        .whiteSpace('pre-wrap'),
    );
  tabs.flex(1).min_height(0);

  return Column(title, tabs).gap(20).flex(1).min_height(0);
}
