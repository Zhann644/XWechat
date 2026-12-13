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
import type { ChatStore } from '../store.js';
import { CONNECTION_LABELS } from '../model/index.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';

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
  readonly #closeButton: AppIconButtonComponent;
  #onClose: (() => void) | null = null;

  constructor(store: ChatStore) {
    super();
    this.className('xw-settings-overlay is-hidden')
      .attr('data-testid', 'settings-panel')
      .attr('role', 'dialog')
      .attr('aria-modal', 'true')
      .attr('aria-label', '设置')
      .attr('aria-hidden', 'true')
      .attr('inert', '')
      .style('display', 'none');

    this.on('click', (event) => {
      if (event.target === this.element) {
        this.#onClose?.();
      }
    });

    let closeButton!: AppIconButtonComponent;
    this.buildChildren(() => {
      const dialog = Column({ space: 0 }, () => {
        const head = Row({ space: 8 }, () => {
          Text('设置')
            .fontSize(14)
            .fontWeight(FontWeight.SemiBold)
            .className('xw-settings-title');

          closeButton = AppIconButton('close', '关闭设置');
          closeButton.onClick(() => {
            this.#onClose?.();
          });
        });
        head.className('xw-settings-head');

        SettingsRow(
          '连接状态',
          () => CONNECTION_LABELS[store.connection.value.status],
        );
        SettingsRow('外观', '深色');
        SettingsRow('版本', '0.1.0');
      });
      dialog.className('xw-settings-dialog');
    });

    this.#closeButton = closeButton;
  }

  /** 添加关闭监听；重复调用会替换上一个监听。 */
  onClose(listener: () => void): this {
    this.#onClose = listener;
    return this;
  }

  focusCloseButton(): void {
    this.#closeButton.buttonElement.focus();
  }

  setOpen(open: boolean): void {
    if (!open) {
      const active = document.activeElement;
      if (active !== null && this.element.contains(active)) {
        (active as HTMLElement).blur();
      }
    }

    this.toggleClass('is-hidden', !open)
      .style('display', open ? 'flex' : 'none')
      .attr('aria-hidden', String(!open));

    if (open) {
      this.element.removeAttribute('inert');
    } else {
      this.element.setAttribute('inert', '');
    }
  }
}

export function SettingsPanel(store: ChatStore): SettingsPanelComponent {
  const panel = new SettingsPanelComponent(store);
  registerChild(panel);
  return panel;
}
