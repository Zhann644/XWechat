import { Button, ButtonComponent, Column, ColumnComponent, Text } from '../../core/index.js';
import { registerChild, withoutParent } from '../../core/component.js';
import { registerStyle } from '../../core/style.js';
import { Icon, type IconName } from './primitives.js';

export interface ActionMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly onSelect: () => void;
}

export interface ActionMenuOptions {
  readonly icon: IconName;
  readonly label: string;
  readonly items: readonly ActionMenuItem[];
  readonly className?: string;
  readonly testId?: string;
}

registerStyle('action-menu', `
  .xw-action-menu { position: fixed; z-index: 200; min-width: 180px; padding: 4px; border: 1px solid var(--xw-border-strong); border-radius: 12px; background: var(--xw-elevated); box-shadow: var(--xw-shadow); animation: xw-menu-in .16s var(--xw-ease); }
  .xw-action-item { width: 100%; height: 34px; gap: 9px; padding: 0 10px; border-radius: 7px; color: var(--xw-text-muted); font-size: 12px; text-align: left; }
  .xw-action-item:hover { background: var(--xw-active); color: var(--xw-text); }
  @keyframes xw-menu-in { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
`);

export class ActionMenuComponent extends ButtonComponent {
  readonly #items: readonly ActionMenuItem[];
  readonly #testId: string | undefined;
  #menu: ColumnComponent | null = null;
  #removeDocs: (() => void) | null = null;

  constructor(options: ActionMenuOptions) {
    super();
    this.#items = options.items;
    this.#testId = options.testId;
    this.className('xw-action-trigger').attr('aria-label', options.label).attr('aria-haspopup', 'menu');
    if (options.className !== undefined) this.className(options.className);
    if (options.testId !== undefined) this.attr('data-testid', options.testId);
    this.buildChildren(() => { Icon(options.icon, 20); });
    this.onClick(() => this.toggle());
  }

  protected override onUnmount(): void { this.close(); }
  protected override onDispose(): void { this.close(); }

  private toggle(): void { if (this.#menu !== null) this.close(); else this.open(); }
  private open(): void {
    const menu = withoutParent(() => Column({ space: 2 }, () => {
      for (const item of this.#items) {
        const button = Button();
        button.className('xw-action-item').attr('role', 'menuitem').attr('data-testid', this.#testId !== undefined ? `${this.#testId}-${item.id}` : `action-${item.id}`);
        button.addChild(withoutParent(() => Icon(item.icon, 15)));
        button.addChild(withoutParent(() => Text(item.label)));
        button.onClick(() => { this.close(); item.onSelect(); });
      }
    }));
    menu.className('xw-action-menu').attr('role', 'menu');
    menu.mount(document.body);
    this.#menu = menu;
    const rect = this.element.getBoundingClientRect();
    const width = 190;
    menu.style('left', `${Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8))}px`).style('top', `${rect.top}px`);
    const pointer = (event: PointerEvent): void => {
      if (event.target instanceof Node && (this.element.contains(event.target) || (this.#menu?.element.contains(event.target) ?? false))) return;
      this.close();
    };
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') this.close(); };
    document.addEventListener('pointerdown', pointer, true);
    document.addEventListener('keydown', key, true);
    this.#removeDocs = () => {
      document.removeEventListener('pointerdown', pointer, true);
      document.removeEventListener('keydown', key, true);
    };
  }
  private close(): void {
    this.#removeDocs?.(); this.#removeDocs = null;
    this.#menu?.dispose(); this.#menu = null;
  }
}
export function ActionMenu(options: ActionMenuOptions): ActionMenuComponent {
  const menu = new ActionMenuComponent(options);
  registerChild(menu);
  return menu;
}
