import {
  Button,
  ButtonComponent,
  Column,
  ColumnComponent,
  RowComponent,
  Text,
  TextComponent,
  type TextContent,
} from '../../core/index.js';
import { registerChild, withChildren, type ChildrenCallback } from '../../core/component.js';
import { registerStyle } from '../../core/style.js';

export type IconName =
  | 'chat' | 'users' | 'plugin' | 'gear' | 'user' | 'plus'
  | 'search' | 'close' | 'chevron' | 'arrow-up' | 'info';

const ICONS: Record<IconName, string> = {
  chat: '<path d="M20.5 11.5a8.5 8.5 0 0 1-12.28 7.55L3 20.5l1.45-5.15A8.5 8.5 0 1 1 20.5 11.5Z"/><path d="M8.5 10.5h7"/><path d="M8.5 14h4.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  plugin: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="m17.5 14 3.5 3.5-3.5 3.5-3.5-3.5Z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82A1.65 1.65 0 0 0 3.37 14H3a2 2 0 0 1 0-4h.37a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  close: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  'arrow-up': '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
};

registerStyle('icon', `.xw-icon { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; } .xw-icon svg { display: block; }`);

export class IconComponent extends ColumnComponent {
  constructor(name: IconName, size = 18) {
    super();
    this.className('xw-icon').attr('aria-hidden', 'true');
    this.element.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  }
}
export function Icon(name: IconName, size = 18): IconComponent {
  const icon = new IconComponent(name, size);
  registerChild(icon);
  return icon;
}

registerStyle('icon-button', `
  .xw-icon-button { width: 34px; height: 34px; border-radius: 10px; color: var(--xw-text-muted); transition: background .16s var(--xw-ease), color .16s; }
  .xw-icon-button:hover { background: var(--xw-hover); color: var(--xw-text); }
  .xw-icon-button:disabled { opacity: .4; cursor: not-allowed; }
`);
export class IconButtonComponent extends ButtonComponent {
  constructor(icon: IconName, label: string, size = 18) {
    super();
    this.className('xw-icon-button').attr('aria-label', label);
    this.buildChildren(() => { Icon(icon, size); });
  }
}
export function IconButton(icon: IconName, label: string, size = 18): IconButtonComponent {
  const button = new IconButtonComponent(icon, label, size);
  registerChild(button);
  return button;
}

registerStyle('avatar', `
  .xw-avatar { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: 0 0 34px; border: 1px solid var(--xw-border); border-radius: 999px; background: var(--xw-panel); color: var(--xw-text); font-size: 11px; font-weight: 600; letter-spacing: .02em; }
  .xw-avatar-sm { width: 28px; height: 28px; flex-basis: 28px; font-size: 10px; }
  .xw-avatar-lg { width: 48px; height: 48px; flex-basis: 48px; font-size: 15px; }
`);
export class AvatarComponent extends ColumnComponent {
  constructor(initials: TextContent, size: 'sm' | 'md' | 'lg' = 'md') {
    super();
    this.className('xw-avatar').attr('aria-hidden', 'true');
    if (size === 'sm') this.className('xw-avatar-sm');
    if (size === 'lg') this.className('xw-avatar-lg');
    this.buildChildren(() => { Text(initials); });
  }
}
export function Avatar(initials: TextContent, size: 'sm' | 'md' | 'lg' = 'md'): AvatarComponent {
  const avatar = new AvatarComponent(initials, size);
  registerChild(avatar);
  return avatar;
}

registerStyle('empty', `
  .xw-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; max-width: 320px; margin: auto; padding: 32px 16px; text-align: center; }
  .xw-empty-icon { width: 44px; height: 44px; margin-bottom: 14px; border: 1px solid var(--xw-border); border-radius: 14px; color: var(--xw-text-muted); }
  .xw-empty-title { color: var(--xw-text); font-size: 14px; font-weight: 600; }
  .xw-empty-desc { margin-top: 7px; color: var(--xw-text-faint); font-size: 11.5px; line-height: 1.6; }
  .xw-empty-action { height: 32px; margin-top: 16px; padding: 0 14px; border: 1px solid var(--xw-border-strong); border-radius: 9px; color: var(--xw-text); font-size: 11.5px; }
  .xw-empty-action:hover { background: var(--xw-hover); }
`);
export interface EmptyStateOptions {
  readonly title: string;
  readonly description: string;
  readonly icon?: IconName;
  readonly actionLabel?: string;
}
export class EmptyStateComponent extends ColumnComponent {
  #onAction: (() => void) | null = null;
  constructor(options: EmptyStateOptions) {
    super();
    this.className('xw-empty');
    this.buildChildren(() => {
      const icon = Icon(options.icon ?? 'chat', 20);
      icon.className('xw-empty-icon');
      Text(options.title).className('xw-empty-title');
      Text(options.description).className('xw-empty-desc');
      if (options.actionLabel !== undefined) {
        const action = Button(options.actionLabel);
        action.className('xw-empty-action');
        action.onClick(() => { this.#onAction?.(); });
      }
    });
  }
  onAction(listener: () => void): this { this.#onAction = listener; return this; }
}
export function EmptyState(options: EmptyStateOptions): EmptyStateComponent {
  const empty = new EmptyStateComponent(options);
  registerChild(empty);
  return empty;
}

registerStyle('dialog-header', `
  .xw-dialog-header { flex: 0 0 auto; gap: 10px; padding: 16px 20px; border-bottom: 1px solid var(--xw-border); }
  .xw-dialog-heading { min-width: 0; margin-right: auto; }
  .xw-dialog-title { color: var(--xw-text); font-size: 15px; font-weight: 600; }
  .xw-dialog-subtitle { color: var(--xw-text-faint); font-size: 10.5px; }
`);
export interface DialogHeaderOptions {
  readonly title: TextContent;
  readonly subtitle?: TextContent;
  readonly leading?: () => void;
  readonly closeLabel: string;
  readonly onClose: () => void;
}
export class DialogHeaderComponent extends RowComponent {
  readonly closeButton: IconButtonComponent;
  constructor(options: DialogHeaderOptions) {
    super();
    this.className('xw-dialog-header');
    let close!: IconButtonComponent;
    this.buildChildren(() => {
      if (options.leading !== undefined) options.leading();
      const heading = Column({ space: 3 }, () => {
        Text(options.title).className('xw-dialog-title');
        if (options.subtitle !== undefined) Text(options.subtitle).className('xw-dialog-subtitle');
      });
      heading.className('xw-dialog-heading');
      close = IconButton('close', options.closeLabel);
      close.onClick(() => { options.onClose(); });
    });
    this.closeButton = close;
  }
}
export function DialogHeader(options: DialogHeaderOptions): DialogHeaderComponent {
  const header = new DialogHeaderComponent(options);
  registerChild(header);
  return header;
}

export type ModalSize = 'md' | 'lg' | 'xl';
registerStyle('modal', `
  .xw-modal-overlay { position: absolute; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 28px; background: var(--xw-overlay); opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .18s var(--xw-ease), visibility 0s .18s; }
  .xw-modal-overlay.is-open { opacity: 1; visibility: visible; pointer-events: auto; transition: opacity .18s var(--xw-ease); }
  .xw-modal-panel { display: flex; flex-direction: column; width: min(560px, 100%); max-height: min(760px, 100%); min-height: 0; overflow: hidden; border: 1px solid var(--xw-border-strong); border-radius: 18px; background: var(--xw-elevated); box-shadow: var(--xw-shadow); opacity: .6; transform: translateY(10px) scale(.985); transition: opacity .18s var(--xw-ease), transform .22s var(--xw-ease); }
  .xw-modal-overlay.is-open .xw-modal-panel { opacity: 1; transform: none; }
  .xw-modal-overlay.is-lg .xw-modal-panel { width: min(860px, 100%); height: 76vh; }
  .xw-modal-overlay.is-xl .xw-modal-panel { width: min(960px, 100%); height: 82vh; }
  @media (max-width: 860px) {
    .xw-modal-overlay { padding: 0; }
    .xw-modal-panel, .xw-modal-overlay.is-lg .xw-modal-panel, .xw-modal-overlay.is-xl .xw-modal-panel { width: 100%; height: 100%; max-height: none; border: 0; border-radius: 0; }
  }
`);
export class ModalFrameComponent extends ColumnComponent {
  readonly panel: ColumnComponent;
  #onClose: (() => void) | null = null;
  #closeButton: IconButtonComponent | null = null;
  constructor(options: { readonly label: string; readonly testId: string; readonly size?: ModalSize }) {
    super();
    this.className('xw-modal-overlay');
    if (options.size !== undefined && options.size !== 'md') this.className(`is-${options.size}`);
    this.attr('role', 'dialog').attr('aria-modal', 'true').attr('aria-label', options.label).attr('data-testid', options.testId).attr('aria-hidden', 'true').attr('inert', '');
    let panel!: ColumnComponent;
    this.buildChildren(() => { panel = Column({ space: 0 }); panel.className('xw-modal-panel'); });
    this.panel = panel;
    this.on('click', (event) => { if (event.target === this.element) this.#onClose?.(); });
  }
  setCloseButton(button: IconButtonComponent): void { this.#closeButton = button; }
  onClose(listener: () => void): this { this.#onClose = listener; return this; }
  focusCloseButton(): void { this.#closeButton?.buttonElement.focus(); }
  setOpen(open: boolean): void {
    if (!open) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && this.element.contains(active)) active.blur();
    }
    this.toggleClass('is-open', open).attr('aria-hidden', String(!open));
    if (open) this.element.removeAttribute('inert');
    else this.element.setAttribute('inert', '');
  }
  append(content: ChildrenCallback): void { withChildren(this.panel, content); }
}
export function ModalFrame(options: { readonly label: string; readonly testId: string; readonly size?: ModalSize }): ModalFrameComponent {
  const frame = new ModalFrameComponent(options);
  registerChild(frame);
  return frame;
}

registerStyle('badge', `
  .xw-badge { display: inline-flex; min-width: 17px; height: 17px; align-items: center; justify-content: center; padding: 0 5px; border-radius: 999px; background: var(--xw-primary); color: var(--xw-primary-text); font-size: 9.5px; font-weight: 600; line-height: 1; }
`);
export class BadgeComponent extends TextComponent {
  constructor(value: TextContent) {
    super(value);
    this.className('xw-badge');
  }
}
export function Badge(value: TextContent): BadgeComponent {
  const badge = new BadgeComponent(value);
  registerChild(badge);
  return badge;
}
