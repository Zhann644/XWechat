import { ButtonComponent } from '@/core/components/button.js';
import { Icon, type IconName } from '@/core/components/icon.js';
import { registerStyle } from '@/core/style.js';

export type IconButtonVariant = 'ghost' | 'primary' | 'danger' | 'selected';

registerStyle(
  'icon-button',
  `
  .xw-icon-button {
    width: var(--xw-icon-button-size, 36px);
    height: var(--xw-icon-button-size, 36px);
    flex: 0 0 auto;
    padding: 0;
    border-color: transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--xw-text-muted);
  }
  .xw-icon-button:hover:not(:disabled) {
    background: var(--xw-hover);
    color: var(--xw-text);
  }
  .xw-icon-button:active:not(:disabled) { background: var(--xw-hover); }
  .xw-icon-button:focus-visible {
    outline: 2px solid var(--xw-primary-ring);
    outline-offset: 2px;
  }
  .xw-icon-button:disabled {
    background: transparent;
    color: var(--xw-text-faint);
    opacity: 0.45;
  }
  .xw-icon-button.is-primary {
    background: var(--xw-primary);
    color: var(--xw-primary-text);
  }
  .xw-icon-button.is-primary:hover:not(:disabled) {
    background: var(--xw-primary-hover);
    color: var(--xw-primary-text);
  }
  .xw-icon-button.is-primary:active:not(:disabled) {
    background: var(--xw-primary-active);
    color: var(--xw-primary-text);
  }
  .xw-icon-button.is-primary:disabled {
    background: var(--xw-primary-disabled);
    color: var(--xw-text-faint);
  }
  .xw-icon-button.is-danger { color: var(--xw-danger); }
  .xw-icon-button.is-danger:hover:not(:disabled) {
    background: var(--xw-primary-soft);
    color: var(--xw-danger);
  }
  .xw-icon-button.is-selected {
    background: var(--xw-primary-soft);
    color: var(--xw-text);
  }
  .xw-icon-button.is-selected:hover:not(:disabled) {
    background: var(--xw-primary-soft);
    color: var(--xw-text);
  }
  .xw-icon-button.is-selected:active:not(:disabled) {
    background: var(--xw-primary-soft);
    color: var(--xw-text);
  }
  `,
);

export class IconButtonComponent extends ButtonComponent {
  readonly #icon: ReturnType<typeof Icon>;

  constructor(icon: IconName, label: string) {
    super();
    this.className('xw-icon-button');
    this.attr('aria-label', label).attr('title', label);
    this.style('--xw-icon-button-size', 36);
    this.variant('ghost');
    this.#icon = Icon(icon);
    this.addChild(this.#icon);
  }

  size(size: number): this {
    this.style('--xw-icon-button-size', size);
    return this;
  }

  iconSize(size: number): this {
    this.#icon.size(size);
    return this;
  }

  override variant(variant: IconButtonVariant): this {
    this.toggleClass('is-primary', variant === 'primary');
    this.toggleClass('is-danger', variant === 'danger');
    this.toggleClass('is-selected', variant === 'selected');
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.buttonElement.disabled = disabled;
    return this;
  }
}

export function IconButton(
  icon: IconName,
  label: string,
): IconButtonComponent {
  return new IconButtonComponent(icon, label);
}
