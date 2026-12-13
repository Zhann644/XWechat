import { Row, RowComponent, Text } from '../../index.js';
import { registerChild } from '../../component.js';
import {
  CONNECTION_LABELS,
  CONNECTION_TITLES,
  type ChatStore,
  type ConnectionPhase,
} from '../store.js';

/** 顶部连接状态：状态点 + 可响应 Signal 的文案。 */
export class ConnectionStatusComponent extends RowComponent {
  readonly #unsubscribe: () => void;

  constructor(store: ChatStore) {
    super({ space: 6 });
    this.className('xw-status')
      .attr('data-testid', 'status')
      .attr('role', 'status')
      .attr('aria-live', 'polite');

    let dot!: RowComponent;
    this.buildChildren(() => {
      dot = Row();
      dot.className('xw-status-dot');

      const label = Text(
        () => CONNECTION_LABELS[store.connection.value],
      );
      label
        .className('xw-status-label')
        .attr('data-testid', 'status-label');
    });

    const apply = (phase: ConnectionPhase): void => {
      dot.attr('data-status', phase);
      this.attr('title', CONNECTION_TITLES[phase]);
    };
    this.#unsubscribe = store.connection.subscribe(apply);
    apply(store.connection.value);
  }

  protected override onDispose(): void {
    this.#unsubscribe();
  }
}

export function ConnectionStatus(
  store: ChatStore,
): ConnectionStatusComponent {
  const status = new ConnectionStatusComponent(store);
  registerChild(status);
  return status;
}
