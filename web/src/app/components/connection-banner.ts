import { Button, RowComponent, Text } from '../../index.js';
import { registerChild } from '../../component.js';
import type { ChatStore } from '../store.js';
import {
  CONNECTION_LABELS,
  type ConnectionStatus,
} from '../model/index.js';

/** 聊天区顶部细连接状态条；online 时隐藏。 */
export class ConnectionBannerComponent extends RowComponent {
  readonly #unsubscribe: () => void;

  constructor(store: ChatStore) {
    super({ space: 8 });
    this.className('xw-connection-banner')
      .attr('data-testid', 'connection-banner')
      .style('display', 'none');

    let retry!: ReturnType<typeof Button>;
    this.buildChildren(() => {
      Text(() => CONNECTION_LABELS[store.connection.value.status])
        .className('xw-connection-label');

      Text(() => store.connection.value.detail ?? '')
        .className('xw-connection-detail');

      retry = Button('重试');
      retry
        .className('xw-connection-retry')
        .attr('data-testid', 'connection-retry');
      retry.onClick(() => {
        void store.reconnect();
      });
    });

    const apply = (status: ConnectionStatus): void => {
      const visible = status !== 'online';
      this.style('display', visible ? 'flex' : 'none');
      retry.style(
        'display',
        status === 'connecting' ? 'none' : 'inline-flex',
      );
    };
    this.#unsubscribe = store.connection.subscribe((state) => {
      apply(state.status);
    });
    apply(store.connection.value.status);
  }

  protected override onDispose(): void {
    this.#unsubscribe();
  }
}

export function ConnectionBanner(
  store: ChatStore,
): ConnectionBannerComponent {
  const banner = new ConnectionBannerComponent(store);
  registerChild(banner);
  return banner;
}
