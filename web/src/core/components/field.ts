import { Component, type Size } from '@/core/component.js';
import { Column, type ColumnComponent } from '@/core/components/layout.js';
import { Text, type TextComponent } from '@/core/components/text.js';
import { registerStyle } from '@/core/style.js';

export type FieldLabelPosition = 'left' | 'top';

registerStyle(
  'field',
  `
  .xw-field {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }
  .xw-field.is-top {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .xw-field-label {
    flex: 0 0 auto;
    text-align: left;
  }
  .xw-field-control {
    flex: 0 0 auto;
    margin-left: auto;
    min-width: 0;
    display: flex;
    justify-content: flex-end;
  }
  .xw-field.is-top .xw-field-control {
    flex: 0 0 auto;
    width: 100%;
    margin-left: 0;
    justify-content: flex-start;
  }
  `,
);

export class FieldComponent extends Component {
  readonly #label: TextComponent;
  readonly #control: ColumnComponent;

  constructor(label: string, control: Component) {
    super('div');
    this.className('xw-field');

    this.#label = Text(label)
      .className('xw-field-label')
      .color('var(--xw-text-muted)')
      .fontSize(12.5)
      .fontWeight(500);
    this.#control = Column(control).className('xw-field-control');
    this.addChild(this.#label);
    this.addChild(this.#control);
  }

  labelPosition(position: FieldLabelPosition): this {
    this.toggleClass('is-top', position === 'top');
    return this;
  }

  controlWidth(size: Size): this {
    this.#control.width(size).shrink(0);
    return this;
  }
}

export function Field(label: string, control: Component): FieldComponent {
  return new FieldComponent(label, control);
}
