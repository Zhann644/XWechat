import {
  ButtonComponent,
  Row,
  Text,
} from '../../index.js';
import { registerChild } from '../../component.js';

export interface SwitchOptions {
  readonly label: string;
  readonly checked?: boolean;
}

/** 开关控件：按钮语义 + role=switch，onChange 在用户操作后触发。 */
export class SwitchComponent extends ButtonComponent {
  #checked: boolean;
  #onChange: ((checked: boolean) => void) | null = null;

  constructor(options: SwitchOptions) {
    super();
    this.#checked = options.checked ?? false;
    this.className('xw-switch')
      .attr('role', 'switch')
      .attr('aria-label', options.label);
    this.buildChildren(() => {
      const track = Row({ space: 0 }, () => {
        const knob = Text('');
        knob.className('xw-switch-knob');
      });
      track.className('xw-switch-track');
    });

    this.onClick(() => {
      this.setChecked(!this.#checked);
      this.#onChange?.(this.#checked);
    });
    this.sync();
  }

  get checked(): boolean {
    return this.#checked;
  }

  setChecked(checked: boolean): this {
    if (this.#checked === checked) {
      return this;
    }
    this.#checked = checked;
    this.sync();
    return this;
  }

  onChange(listener: (checked: boolean) => void): this {
    this.#onChange = listener;
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.buttonElement.disabled = disabled;
    return this;
  }

  private sync(): void {
    this.toggleClass('is-checked', this.#checked);
    this.attr('aria-checked', String(this.#checked));
  }
}

export function Switch(options: SwitchOptions): SwitchComponent {
  const control = new SwitchComponent(options);
  registerChild(control);
  return control;
}
