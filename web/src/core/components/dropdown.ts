import { Component } from '@/core/component.js';
import { Button, ButtonComponent } from '@/core/components/button.js';
import { Icon } from '@/core/components/icon.js';
import {
  Menu,
  MenuItem,
  type MenuComponent,
  type MenuItemComponent,
} from '@/core/components/menu.js';
import { Text, type TextComponent } from '@/core/components/text.js';
import { registerStyle } from '@/core/style.js';

const CLOSE_DURATION = 180;

registerStyle(
  'dropdown',
  `
  .xw-dropdown {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 160px;
  }
  .xw-dropdown-trigger {
    width: 100%;
    height: 34px;
    justify-content: space-between;
    padding: 0 10px;
    border: 1px solid var(--xw-border-strong);
    border-radius: 8px;
    background: var(--xw-input);
    color: var(--xw-text);
    font-size: 12px;
    font-weight: 400;
  }
  .xw-dropdown-trigger:hover:not(:disabled) {
    border-color: var(--xw-focus);
    background: var(--xw-input);
    color: var(--xw-text);
  }
  .xw-dropdown.is-open .xw-dropdown-trigger {
    border-color: var(--xw-focus);
  }
  .xw-dropdown.is-disabled .xw-dropdown-trigger {
    cursor: not-allowed;
    opacity: 0.55;
  }
  .xw-dropdown-chevron {
    color: var(--xw-text-faint);
    transition: transform var(--xw-duration) var(--xw-ease);
  }
  .xw-dropdown.is-open .xw-dropdown-chevron {
    transform: rotate(180deg);
  }
  .xw-dropdown-menu {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 1000;
    display: none;
    min-width: 160px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    overflow-y: auto;
  }
  .xw-dropdown-menu.is-open {
    display: flex;
    transform-origin: top left;
    animation: xw-dropdown-in-down var(--xw-duration) var(--xw-ease) forwards;
  }
  .xw-dropdown-menu.is-open[data-direction='up'] {
    transform-origin: bottom left;
    animation-name: xw-dropdown-in-up;
  }
  .xw-dropdown-menu.is-closing {
    display: flex;
    pointer-events: none;
    transform-origin: top left;
    animation: xw-dropdown-out-down ${CLOSE_DURATION}ms ease-in forwards;
  }
  .xw-dropdown-menu.is-closing[data-direction='up'] {
    transform-origin: bottom left;
    animation-name: xw-dropdown-out-up;
  }
  .xw-dropdown-menu[data-align='right'] {
    transform-origin: top right;
  }
  .xw-dropdown-menu.is-open[data-direction='up'][data-align='right'] {
    transform-origin: bottom right;
  }
  .xw-dropdown-menu.is-closing[data-direction='up'][data-align='right'] {
    transform-origin: bottom right;
  }
  @keyframes xw-dropdown-in-down {
    from { opacity: 0; transform: translateY(-4px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes xw-dropdown-in-up {
    from { opacity: 0; transform: translateY(4px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes xw-dropdown-out-down {
    from { opacity: 1; transform: translateY(0) scale(1); }
    to { opacity: 0; transform: translateY(-4px) scale(0.98); }
  }
  @keyframes xw-dropdown-out-up {
    from { opacity: 1; transform: translateY(0) scale(1); }
    to { opacity: 0; transform: translateY(4px) scale(0.98); }
  }
  `,
);

interface DropdownItem {
  readonly label: string;
  readonly value: string;
  readonly item: MenuItemComponent;
}

export class DropdownComponent extends Component {
  readonly #label: TextComponent;
  readonly #defaultTrigger: ButtonComponent;
  #trigger: Component;
  readonly #menu: MenuComponent;
  readonly #items: DropdownItem[] = [];
  readonly #listeners: Array<(value: string) => void> = [];
  #placeholder = '请选择';
  #value = '';
  #disabled = false;
  #open = false;
  #menuAlign: 'left' | 'right' = 'left';
  #triggerRotation: number | undefined;
  #closeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super('div');
    this.className('xw-dropdown');

    const label = Text(this.#placeholder)
      .grow(1)
      .color('var(--xw-text-faint)')
      .fontSize(12);
    const chevron = Icon('chevron-down')
      .size(14)
      .className('xw-dropdown-chevron');
    const trigger = Button()
      .className('xw-dropdown-trigger')
      .attr('aria-haspopup', 'menu')
      .attr('aria-expanded', false);
    trigger.addChild(label);
    trigger.addChild(chevron);
    trigger.onClick(() => this.toggle());

    const menu = Menu().className('xw-dropdown-menu');
    this.#label = label;
    this.#defaultTrigger = trigger;
    this.#trigger = trigger;
    this.#menu = menu;
    this.addChild(trigger);
    this.addChild(menu);

    this.listen(document, 'click', (event) => {
      if (!this.#open) return;
      const target = event.target as Node;
      if (
        !this.element.contains(target) &&
        !this.#menu.element.contains(target)
      )
        this.close();
    });
    this.listen(document, 'keydown', (event) => {
      if (!this.#open) return;
      if ((event as KeyboardEvent).key === 'Escape') this.close();
    });

    const view = this.element.ownerDocument.defaultView;
    if (view)
      this.listen(view, 'resize', () => {
        if (this.#open) this.positionMenu();
      });
  }

  get value(): string {
    return this.#value;
  }

  set value(value: string) {
    this.#value = value;
    this.syncLabel();
  }

  get isOpen(): boolean {
    return this.#open;
  }

  placeholder(value: string): this {
    this.#placeholder = value;
    this.syncLabel();
    return this;
  }

  menuAlign(align: 'left' | 'right'): this {
    this.#menuAlign = align;
    return this;
  }

  trigger(trigger: Component): this {
    if (this.#trigger !== this.#defaultTrigger) return this;
    this.#defaultTrigger.display('none');
    this.#trigger = trigger;
    trigger.on('click', () => this.toggle());
    trigger.attr('aria-haspopup', 'menu').attr('aria-expanded', false);
    this.addChild(trigger);
    return this;
  }

  disabled(disabled = true): this {
    this.#disabled = disabled;
    this.toggleClass('is-disabled', disabled);
    if (this.#trigger instanceof ButtonComponent)
      this.#trigger.buttonElement.disabled = disabled;
    else this.#trigger.attr('aria-disabled', disabled);
    return this;
  }

  rotateTrigger(degrees: number): this {
    this.#triggerRotation = degrees;
    this.#trigger
      .style('transition', 'transform var(--xw-duration) var(--xw-ease)')
      .style('transform', 'rotate(0deg)');
    return this;
  }

  item(label: string, value: string = label): this {
    const menuItem = MenuItem(label);
    this.#items.push({ label, value, item: menuItem });
    this.#menu.addChild(menuItem);
    menuItem.onClick(() => this.select(value));
    this.syncLabel();
    return this;
  }

  onChange(listener: (value: string) => void): this {
    this.#listeners.push(listener);
    return this;
  }

  open(): this {
    if (this.#disabled) return this;
    if (this.#open) return this;
    this.#open = true;
    if (this.#closeTimer !== undefined) {
      clearTimeout(this.#closeTimer);
      this.#closeTimer = undefined;
    }
    this.toggleClass('is-open', true);
    this.#trigger.attr('aria-expanded', true);
    if (this.#triggerRotation !== undefined)
      this.#trigger.style(
        'transform',
        `rotate(${this.#triggerRotation}deg)`,
      );
    this.#menu.toggleClass('is-closing', false);
    this.#menu.toggleClass('is-open', true);
    if (this.isMounted) {
      this.menuParent().appendChild(this.#menu.element);
      this.positionMenu();
    }
    return this;
  }

  close(): this {
    if (!this.#open) return this;
    this.#open = false;
    this.toggleClass('is-open', false);
    this.#trigger.attr('aria-expanded', false);
    if (this.#triggerRotation !== undefined)
      this.#trigger.style('transform', 'rotate(0deg)');
    this.#menu.toggleClass('is-open', false);
    this.#menu.toggleClass('is-closing', true);
    if (this.isMounted)
      this.#closeTimer = setTimeout(
        () => this.finishClose(),
        CLOSE_DURATION,
      );
    else this.finishClose();
    return this;
  }

  protected override onMount(): void {
    if (this.#open && this.isMounted) {
      this.menuParent().appendChild(this.#menu.element);
      this.positionMenu();
    }
  }

  protected override onUnmount(): void {
    if (this.#open) this.close();
    this.finishClose();
  }

  private menuParent(): HTMLElement {
    const dialog = this.element.closest('dialog');
    return dialog instanceof HTMLElement
      ? dialog
      : this.element.ownerDocument.body;
  }

  private finishClose(): void {
    if (this.#closeTimer !== undefined) {
      clearTimeout(this.#closeTimer);
      this.#closeTimer = undefined;
    }
    this.#menu.toggleClass('is-closing', false);
    if (this.#menu.isMounted) this.element.appendChild(this.#menu.element);
  }

  toggle(): this {
    if (this.#disabled) return this;
    return this.#open ? this.close() : this.open();
  }

  private select(value: string): void {
    this.#value = value;
    this.syncLabel();
    this.close();
    for (const listener of this.#listeners) listener(value);
  }

  private positionMenu(): void {
    const menu = this.#menu.element;
    const rect = this.#trigger.element.getBoundingClientRect();
    const view = this.element.ownerDocument.defaultView;
    if (!view) return;

    const gap = 4;
    const margin = 8;
    const width = Math.max(rect.width, menu.offsetWidth);
    menu.style.width = `${width}px`;
    const height = menu.offsetHeight;

    const spaceBelow = view.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const direction =
      spaceBelow >= height || spaceBelow >= spaceAbove ? 'down' : 'up';
    const top =
      direction === 'down'
        ? rect.bottom + gap
        : rect.top - gap - height;
    const maxLeft = Math.max(margin, view.innerWidth - width - margin);
    const rawLeft =
      this.#menuAlign === 'right' ? rect.right - width : rect.left;
    const left = Math.min(Math.max(rawLeft, margin), maxLeft);
    const maxTop = Math.max(margin, view.innerHeight - height - margin);

    menu.style.left = `${left}px`;
    menu.style.top = `${Math.min(Math.max(top, margin), maxTop)}px`;
    this.#menu.attr('data-direction', direction);
    this.#menu.attr('data-align', this.#menuAlign);
  }

  private syncLabel(): void {
    const selected = this.#items.find(
      (item) => item.value === this.#value,
    );
    this.#label
      .text(selected?.label ?? this.#placeholder)
      .color(selected ? 'var(--xw-text)' : 'var(--xw-text-faint)');
    for (const item of this.#items)
      item.item.toggleClass('is-selected', item.value === this.#value);
  }
}

export function Dropdown(): DropdownComponent {
  return new DropdownComponent();
}
