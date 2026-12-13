import {
  Button,
  ColumnComponent,
  FontWeight,
  Row,
  Text,
  type TextContent,
} from '../../index.js';
import { registerChild } from '../../component.js';
import type { IconName } from '../icons.js';
import { Icon } from './icon.js';

export interface EmptyStateOptions {
  readonly title: TextContent;
  readonly description: TextContent;
  readonly actionLabel?: string;
  readonly icon?: IconName;
}

/** 居中空状态：图标、标题、弱化说明和可选操作按钮。 */
export class EmptyStateComponent extends ColumnComponent {
  #onAction: (() => void) | null = null;

  constructor(options: EmptyStateOptions) {
    super();
    this.className('xw-empty').attr('data-testid', 'empty-state');

    this.buildChildren(() => {
      const icon = Row({ space: 0 }, () => {
        Icon(options.icon ?? 'chat', 22);
      });
      icon.className('xw-empty-icon');

      const title = Text(options.title)
        .fontSize(14)
        .fontWeight(FontWeight.SemiBold);
      title.className('xw-empty-title');

      const description = Text(options.description);
      description.className('xw-empty-desc');

      if (options.actionLabel !== undefined) {
        const action = Button(options.actionLabel);
        action
          .className('xw-empty-action')
          .attr('data-testid', 'empty-action');
        action.onClick(() => {
          this.#onAction?.();
        });
      }
    });
  }

  /** 添加操作按钮监听；重复调用会替换上一个监听。 */
  onAction(listener: () => void): this {
    this.#onAction = listener;
    return this;
  }
}

export function EmptyState(
  options: EmptyStateOptions,
): EmptyStateComponent {
  const empty = new EmptyStateComponent(options);
  registerChild(empty);
  return empty;
}
