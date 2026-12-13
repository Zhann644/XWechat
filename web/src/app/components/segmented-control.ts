import {
  Button,
  RowComponent,
  Text,
  type ButtonComponent,
  type TextComponent,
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

/**
 * 分段选择：支持任意数量的枚举项。
 * 白色滑块在深色轨道上平滑移动，视觉与开关一致。
 */
export class SegmentedControlComponent extends RowComponent {
  readonly #buttons = new Map<string, ButtonComponent>();
  readonly #thumb: TextComponent;
  #value: string;
  #onChange: ((value: string) => void) | null = null;
  #resizeObserver: ResizeObserver | null = null;

  constructor(options: SegmentedControlOptions) {
    super({ space: 2 });
    this.#value = options.value;
    this.className('xw-segmented')
      .attr('role', 'group')
      .attr('aria-label', options.label);

    let thumb!: TextComponent;
    this.buildChildren(() => {
      thumb = Text('');
      thumb.className('xw-segmented-thumb');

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
    this.#thumb = thumb;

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
    this.syncThumb();
    return this;
  }

  onChange(listener: (value: string) => void): this {
    this.#onChange = listener;
    return this;
  }

  setDisabled(disabled: boolean): this {
    for (const button of this.#buttons.values()) {
      button.buttonElement.disabled = disabled;
    }
    return this;
  }

  protected override onMount(): void {
    this.syncThumb();
    if (typeof ResizeObserver !== 'undefined') {
      this.#resizeObserver = new ResizeObserver(() => {
        this.syncThumb();
      });
      this.#resizeObserver.observe(this.element);
    }
  }

  protected override onUnmount(): void {
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
  }

  protected override onDispose(): void {
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
  }

  private syncThumb(): void {
    const button = this.#buttons.get(this.#value);
    if (button === undefined) {
      return;
    }
    const element = button.buttonElement;
    if (this.element.offsetWidth === 0 || element.offsetWidth === 0) {
      return;
    }
    this.#thumb
      .style('left', `${element.offsetLeft}px`)
      .style('width', `${element.offsetWidth}px`);
    this.className('is-measured');
  }
}

export function SegmentedControl(
  options: SegmentedControlOptions,
): SegmentedControlComponent {
  const control = new SegmentedControlComponent(options);
  registerChild(control);
  return control;
}
