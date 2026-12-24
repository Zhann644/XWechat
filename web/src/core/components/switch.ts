import { Component } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'switch',
  `
  .xw-switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    user-select: none;
  }
  .xw-switch-input {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    opacity: 0;
  }
  .xw-switch-track {
    width: 34px;
    height: 20px;
    padding: 2px;
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    background: var(--xw-border-strong);
    transition: background var(--xw-duration) var(--xw-ease);
  }
  .xw-switch-thumb {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--xw-text-muted);
    transition:
      transform var(--xw-duration) var(--xw-ease),
      background var(--xw-duration) var(--xw-ease);
  }
  .xw-switch-input:checked + .xw-switch-track {
    background: var(--xw-primary);
  }
  .xw-switch-input:checked + .xw-switch-track .xw-switch-thumb {
    transform: translateX(14px);
    background: var(--xw-primary-text);
  }
  .xw-switch-input:focus-visible + .xw-switch-track {
    outline: 2px solid var(--xw-primary-ring);
    outline-offset: 2px;
  }
  .xw-switch-input:disabled + .xw-switch-track { opacity: 0.45; }
  `,
);

class SwitchInputComponent extends Component {
  constructor() {
    super('input');
    this.className('xw-switch-input').attr('type', 'checkbox');
  }
}

class SwitchThumbComponent extends Component {
  constructor() {
    super('span');
    this.className('xw-switch-thumb');
  }
}

class SwitchTrackComponent extends Component {
  constructor() {
    super('span');
    this.className('xw-switch-track');
    this.addChild(new SwitchThumbComponent());
  }
}

export class SwitchComponent extends Component {
  readonly #input: SwitchInputComponent;

  constructor() {
    super('label');
    this.className('xw-switch');

    const input = new SwitchInputComponent();
    this.#input = input;
    this.addChild(input);
    this.addChild(new SwitchTrackComponent());
  }

  get checked(): boolean {
    return (this.#input.element as HTMLInputElement).checked;
  }

  set checked(value: boolean) {
    (this.#input.element as HTMLInputElement).checked = value;
  }

  onChange(listener: (checked: boolean) => void): this {
    this.#input.on('change', () => listener(this.checked));
    return this;
  }

  disabled(disabled = true): this {
    (this.#input.element as HTMLInputElement).disabled = disabled;
    return this;
  }
}

export function Switch(): SwitchComponent {
  return new SwitchComponent();
}
