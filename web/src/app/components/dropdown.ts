import {
  Button,
  ButtonComponent,
  Column,
  ColumnComponent,
  Text,
  type TextComponent,
} from '../../index.js';
import { registerChild, withoutParent } from '../../component.js';
import { Icon } from './icon.js';

export interface DropdownOption {
  readonly value: string;
  readonly label: string;
}

export interface DropdownOptions {
  readonly label: string;
  readonly value: string;
  readonly options: readonly DropdownOption[];
  readonly placeholder?: string;
  readonly testId?: string;
}

/**
 * 自定义下拉框：按钮触发器 + 浮层 listbox。
 *
 * 浮层挂到 document.body，使用 fixed 定位，避免被 modal/滚动容器裁剪。
 * 支持鼠标、Enter/Space、方向键、Home/End、Escape 和点击外部关闭。
 */
export class DropdownComponent extends ButtonComponent {
  readonly #label: string;
  readonly #placeholder: string;
  readonly #testId: string | undefined;
  readonly #labelText: TextComponent;
  readonly #optionButtons = new Map<string, ButtonComponent>();
  #options: readonly DropdownOption[];
  #value: string;
  #menu: ColumnComponent | null = null;
  #open = false;
  #disabled = false;
  #removeDocumentListeners: (() => void) | null = null;
  #onChange: ((value: string) => void) | null = null;

  constructor(options: DropdownOptions) {
    super();
    this.#label = options.label;
    this.#placeholder = options.placeholder ?? '请选择';
    this.#testId = options.testId;
    this.#options = [...options.options];
    this.#value = options.value;

    this.className('xw-dropdown')
      .attr('role', 'combobox')
      .attr('aria-haspopup', 'listbox')
      .attr('aria-expanded', 'false')
      .attr('aria-label', options.label);
    if (options.testId !== undefined) {
      this.attr('data-testid', options.testId);
    }

    let labelText!: TextComponent;
    this.buildChildren(() => {
      labelText = Text('');
      labelText.className('xw-dropdown-value');
      Icon('chevron', 14).className('xw-dropdown-icon');
    });
    this.#labelText = labelText;

    this.onClick(() => {
      if (this.#open) {
        this.close(true);
      } else {
        this.open();
      }
    });
    this.on('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        this.open();
      } else if (event.key === 'Escape') {
        this.close(true);
      }
    });

    this.syncLabel();
  }

  get value(): string {
    return this.#value;
  }

  setValue(value: string): this {
    this.#value = value;
    this.syncLabel();
    return this;
  }

  setOptions(options: readonly DropdownOption[]): this {
    this.#options = [...options];
    if (!options.some((option) => option.value === this.#value)) {
      const first = options[0];
      this.#value = first?.value ?? '';
    }
    this.close(false);
    this.syncLabel();
    return this;
  }

  onChange(listener: (value: string) => void): this {
    this.#onChange = listener;
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.#disabled = disabled;
    this.buttonElement.disabled = disabled;
    if (disabled) {
      this.close(false);
    }
    return this;
  }

  protected override onUnmount(): void {
    this.teardown();
    this.resetTrigger();
  }

  protected override onDispose(): void {
    this.teardown();
  }

  private open(): void {
    if (this.#disabled || this.#open || this.#options.length === 0) {
      return;
    }

    this.#optionButtons.clear();
    const menu = withoutParent(() =>
      Column({ space: 2 }, () => {
        for (const option of this.#options) {
          const button = Button(option.label);
          const selected = option.value === this.#value;
          button
            .className('xw-dropdown-option')
            .attr('role', 'option')
            .attr('aria-selected', String(selected))
            .attr('data-value', option.value);
          if (selected) {
            button.className('is-active');
          }
          if (this.#testId !== undefined) {
            button.attr(
              'data-testid',
              `${this.#testId}-option-${option.value}`,
            );
          }
          button.onClick(() => {
            this.select(option.value);
          });
          button.on('keydown', (event) => {
            this.onOptionKeydown(option.value, event);
          });
          this.#optionButtons.set(option.value, button);
        }
      }),
    );
    menu
      .className('xw-dropdown-menu')
      .attr('role', 'listbox')
      .attr('aria-label', this.#label);
    if (this.#testId !== undefined) {
      menu.attr('data-testid', `${this.#testId}-menu`);
    }
    menu.mount(document.body);
    this.#menu = menu;
    this.#open = true;
    this.className('is-open').attr('aria-expanded', 'true');

    const rect = this.element.getBoundingClientRect();
    const menuHeight = Math.min(
      menu.element.offsetHeight || 240,
      240,
    );
    let top = rect.bottom + 6;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuHeight - 6);
    }
    const width = Math.max(rect.width, 160);
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - width - 8),
    );
    menu
      .style('position', 'fixed')
      .style('left', `${left}px`)
      .style('top', `${top}px`)
      .style('min-width', `${width}px`);

    const selectedButton =
      this.#optionButtons.get(this.#value) ??
      this.#optionButtons.values().next().value;
    selectedButton?.buttonElement.focus();

    this.bindDocumentListeners();
  }

  private close(restoreFocus: boolean): void {
    this.teardown();
    this.resetTrigger();
    if (
      restoreFocus &&
      !this.isDisposed &&
      !this.#disabled
    ) {
      this.buttonElement.focus();
    }
  }

  private teardown(): void {
    this.#removeDocumentListeners?.();
    this.#removeDocumentListeners = null;
    this.#menu?.dispose();
    this.#menu = null;
    this.#optionButtons.clear();
    this.#open = false;
  }

  private resetTrigger(): void {
    if (this.isDisposed) return;
    this.toggleClass('is-open', false).attr('aria-expanded', 'false');
  }

  private select(value: string): void {
    const option = this.#options.find((item) => item.value === value);
    if (option === undefined) {
      return;
    }
    const changed = this.#value !== value;
    this.setValue(value);
    this.close(true);
    if (changed) {
      this.#onChange?.(value);
    }
  }

  private syncLabel(): void {
    const option = this.#options.find(
      (item) => item.value === this.#value,
    );
    this.#labelText.text(option?.label ?? this.#placeholder);
  }

  private onOptionKeydown(value: string, event: KeyboardEvent): void {
    const values = [...this.#optionButtons.keys()];
    const index = values.indexOf(value);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = values[(index + delta + values.length) % values.length];
      if (next !== undefined) {
        this.#optionButtons.get(next)?.buttonElement.focus();
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      values[0] !== undefined &&
        this.#optionButtons.get(values[0])?.buttonElement.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      const last = values[values.length - 1];
      last !== undefined &&
        this.#optionButtons.get(last)?.buttonElement.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.close(true);
    }
  }

  private bindDocumentListeners(): void {
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        (this.element.contains(target) ||
          (this.#menu?.element.contains(target) ?? false))
      ) {
        return;
      }
      this.close(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close(true);
      }
    };
    const onScroll = (event: Event): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        (this.#menu?.element.contains(target) ?? false)
      ) {
        return;
      }
      this.close(false);
    };
    const onResize = (): void => {
      this.close(false);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    this.#removeDocumentListeners = () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }
}

export function Dropdown(options: DropdownOptions): DropdownComponent {
  const dropdown = new DropdownComponent(options);
  registerChild(dropdown);
  return dropdown;
}
