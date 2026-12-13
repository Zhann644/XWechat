import { Signal } from '../../signal.js';

export type Density = 'comfortable' | 'compact';

/** 本地界面设置；真实持久化留给后续账号/设备设置。 */
export class SettingsStore {
  readonly desktopNotifications = new Signal(true);
  readonly messageSound = new Signal(true);
  readonly readReceipts = new Signal(true);
  readonly autoReconnect = new Signal(true);
  readonly density = new Signal<Density>('comfortable');
}
