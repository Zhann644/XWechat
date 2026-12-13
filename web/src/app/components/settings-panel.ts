import {
  Column,
  ColumnComponent,
  FontWeight,
  Row,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import { CONNECTION_LABELS } from '../model/index.js';
import type { Density, SettingsStore } from '../store/settings-store.js';
import {
  AppIconButton,
  type AppIconButtonComponent,
} from './app-icon-button.js';
import { SegmentedControl } from './segmented-control.js';
import { SettingRow, SettingsSection } from './settings-controls.js';
import { Switch } from './switch.js';

function switchSetting(
  label: string,
  signal: { value: boolean },
): ReturnType<typeof Switch> {
  const control = Switch({ label, checked: signal.value });
  control.onChange((checked) => {
    signal.value = checked;
  });
  return control;
}

/** 设置弹窗：偏好、通知、连接和关于信息。 */
export class SettingsPanelComponent extends ColumnComponent {
  readonly #closeButton: AppIconButtonComponent;
  #onClose: (() => void) | null = null;

  constructor(store: ChatStore, settings: SettingsStore) {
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
          const titleGroup = Column({ space: 3 }, () => {
            Text('设置')
              .fontSize(15)
              .fontWeight(FontWeight.SemiBold)
              .className('xw-settings-title');
            Text('偏好、通知与连接').className(
              'xw-settings-subtitle',
            );
          });
          titleGroup.className('xw-settings-title-group');

          closeButton = AppIconButton('close', '关闭设置');
          closeButton.onClick(() => {
            this.#onClose?.();
          });
        });
        head.className('xw-settings-head');

        const body = Column({ space: 0 }, () => {
          SettingsSection(
            '通知',
            '控制桌面提醒和声音。',
            () => {
              SettingRow({
                label: '桌面通知',
                description: '有新消息时显示系统通知。',
                control: () =>
                  switchSetting(
                    '桌面通知',
                    settings.desktopNotifications,
                  ),
              });
              SettingRow({
                label: '消息声音',
                description: '收到消息时播放提示音。',
                control: () =>
                  switchSetting('消息声音', settings.messageSound),
              });
            },
          );

          SettingsSection(
            '消息',
            '调整消息显示和已读行为。',
            () => {
              SettingRow({
                label: '已读回执',
                description: '向对方显示已读状态。',
                control: () =>
                  switchSetting(
                    '已读回执',
                    settings.readReceipts,
                  ),
              });
            },
          );

          SettingsSection(
            '外观',
            '控制会话和消息的视觉密度。',
            () => {
              SettingRow({
                label: '消息密度',
                description: '紧凑模式会减少列表和消息间距。',
                control: () => {
                  const control = SegmentedControl({
                    label: '消息密度',
                    value: settings.density.value,
                    options: [
                      { value: 'comfortable', label: '舒适' },
                      { value: 'compact', label: '紧凑' },
                    ],
                  });
                  control.onChange((value) => {
                    settings.density.value = value as Density;
                  });
                  return control;
                },
              });
            },
          );

          SettingsSection(
            '连接',
            '查看当前连接并控制重连行为。',
            () => {
              SettingRow({
                label: '连接状态',
                description: '当前与消息服务的连接。',
                control: () =>
                  Text(
                    () =>
                      CONNECTION_LABELS[
                        store.connection.value.status
                      ],
                  ).className('xw-setting-value'),
              });
              SettingRow({
                label: '自动重连',
                description: '连接断开后自动尝试恢复。',
                control: () =>
                  switchSetting(
                    '自动重连',
                    settings.autoReconnect,
                  ),
              });
            },
          );

          SettingsSection('关于', null, () => {
            SettingRow({
              label: '版本',
              control: () => Text('0.1.0').className('xw-setting-value'),
            });
            SettingRow({
              label: '客户端',
              control: () =>
                Text('XWechat Web').className('xw-setting-value'),
            });
          });
        });
        body.className('xw-settings-body');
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

export function SettingsPanel(
  store: ChatStore,
  settings: SettingsStore,
): SettingsPanelComponent {
  const panel = new SettingsPanelComponent(store, settings);
  registerChild(panel);
  return panel;
}
