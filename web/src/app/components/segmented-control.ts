import {
  Button,
  RowComponent,
  type ButtonComponent,
} from '../../index.js';
import { registerChild } from '../../component.js';

export interface SegmentedOption {
  readonly value: string;
  readonly label: string;
}

export interface SegmentedControlOptions {
  readonly label: string;
  readonly options: readonly SegmentedOption[];
  readonly value: string;
}

/** 分段选择：适合 2-3 个互斥选项，按钮组语义。 */
export class SegmentedControlComponent extends RowComponent {
  readonly #buttons = new Map<string, ButtonComponent>();
  #value: string;
  #onChange: ((value: string) => void) | null = null;

  constructor(options: SegmentedControlOptions) {
    super({ space: 2 });
    this.#value = options.value;
    this.className('xw-segmented')
      .attr('role', 'group')
      .attr('aria-label', options.label);

    this.buildChildren(() => {
      for (const option of options.options) {
        const button = Button(option.label);
        button
          .className('xw-segmented-item')
          .attr('data-value', option.value);
        button.onClick(() => {
          if (this.#value === option.value) {
            return;
          }
          this.setValue(option.value);
          this.#onChange?.(option.value);
        });
        this.#buttons.set(option.value, button);
      }
    });

    this.setValue(options.value);
  }

  get value(): string {
    return this.#value;
  }

  setValue(value: string): this {
    this.#value = value;
    for (const [optionValue, button] of this.#buttons) {
      const active = optionValue === value;
      button.toggleClass('is-active', active);
      button.attr('aria-pressed', String(active));
    }
    return this;
  }

  onChange(listener: (value: string) => void): this {
    this.#onChange = listener;
    return this;
  }
}

export function SegmentedControl(
  options: SegmentedControlOptions,
): SegmentedControlComponent {
  const control = new SegmentedControlComponent(options);
  registerChild(control);
  return control;
}
