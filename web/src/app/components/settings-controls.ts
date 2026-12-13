import {
  Column,
  ColumnComponent,
  RowComponent,
  Text,
  type Component,
  type TextContent,
} from '../../index.js';
import {
  registerChild,
  type ChildrenCallback,
} from '../../component.js';

export interface SettingRowOptions {
  readonly label: TextContent;
  readonly description?: TextContent;
  readonly control: () => Component;
}

/** 设置行：左侧标题/说明，右侧控件由工厂在行内创建。 */
export class SettingRowComponent extends RowComponent {
  constructor(options: SettingRowOptions) {
    super({ space: 16 });
    this.className('xw-setting-row');
    this.buildChildren(() => {
      const copy = Column({ space: 3 }, () => {
        Text(options.label).className('xw-setting-label');
        if (options.description !== undefined) {
          Text(options.description).className(
            'xw-setting-description',
          );
        }
      });
      copy.className('xw-setting-copy');
      options.control();
    });
  }
}

export function SettingRow(
  options: SettingRowOptions,
): SettingRowComponent {
  const row = new SettingRowComponent(options);
  registerChild(row);
  return row;
}

/** 设置分区：标题、说明和一组设置行。 */
export function SettingsSection(
  title: TextContent,
  description: TextContent | null,
  children: ChildrenCallback,
): ColumnComponent {
  const section = Column({ space: 0 }, () => {
    const head = Column({ space: 3 }, () => {
      Text(title).className('xw-settings-section-title');
      if (description !== null) {
        Text(description).className('xw-settings-section-desc');
      }
    });
    head.className('xw-settings-section-head');

    const body = Column({ space: 0 }, children);
    body.className('xw-settings-section-body');
  });
  section.className('xw-settings-section');
  return section;
}
