import {
  Column,
  ColumnComponent,
  FontWeight,
  Row,
  RowComponent,
  Text,
  type TextContent,
} from '../../index.js';
import { registerChild } from '../../component.js';
import {
  CONNECTION_LABELS,
  type ChatStore,
} from '../store.js';
import { AppIconButton } from './app-icon-button.js';

class SettingsRowComponent extends RowComponent {
  constructor(label: TextContent, value: TextContent) {
    super({ space: 12 });
    this.className('xw-settings-row');
    this.buildChildren(() => {
      Text(label).className('xw-settings-label');
      Text(value).className('xw-settings-value');
    });
  }
}

function SettingsRow(
  label: TextContent,
  value: TextContent,
): SettingsRowComponent {
  const row = new SettingsRowComponent(label, value);
  registerChild(row);
  return row;
}

/** 设置弹窗：整个应用上方的遮罩 + 居中面板。 */
export class SettingsPanelComponent extends ColumnComponent {
  #onClose: (() => void) | null = null;

  constructor(store: ChatStore) {
    super();
    this.className('xw-settings-overlay is-hidden')
      .attr('data-testid', 'settings-panel')
      .attr('role', 'dialog')
      .attr('aria-modal', 'true')
      .attr('aria-label', '设置')
      .attr('aria-hidden', 'true')
      .style('display', 'none');

    this.on('click', (event) => {
      if (event.target === this.element) {
        this.#onClose?.();
      }
    });

    this.buildChildren(() => {
      const dialog = Column({ space: 0 }, () => {
        const head = Row({ space: 8 }, () => {
          Text('设置')
            .fontSize(14)
            .fontWeight(FontWeight.SemiBold)
            .className('xw-settings-title');

          const close = AppIconButton('close', '关闭设置');
          close.onClick(() => {
            this.#onClose?.();
          });
        });
        head.className('xw-settings-head');

        SettingsRow(
          '连接状态',
          () => CONNECTION_LABELS[store.connection.value],
        );
        SettingsRow('外观', '深色');
        SettingsRow('版本', '0.1.0');
      });
      dialog.className('xw-settings-dialog');
    });
  }

  /** 添加关闭监听；重复调用会替换上一个监听。 */
  onClose(listener: () => void): this {
    this.#onClose = listener;
    return this;
  }

  setOpen(open: boolean): void {
    this.toggleClass('is-hidden', !open)
      .style('display', open ? 'flex' : 'none')
      .attr('aria-hidden', String(!open));
  }
}

export function SettingsPanel(store: ChatStore): SettingsPanelComponent {
  const panel = new SettingsPanelComponent(store);
  registerChild(panel);
  return panel;
}
