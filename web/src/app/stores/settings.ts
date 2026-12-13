import { Signal } from '../../core/signal.js';
import type { Density } from '../model/index.js';

export class SettingsStore {
  readonly desktopNotifications = new Signal(true);
  readonly messageSound = new Signal(true);
  readonly readReceipts = new Signal(true);
  readonly autoReconnect = new Signal(true);
  readonly density = new Signal<Density>('comfortable');
}
