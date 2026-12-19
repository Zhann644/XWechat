import {
  Button,
  ButtonComponent,
  Column,
  ColumnComponent,
  Input,
  RowComponent,
  Text,
  TextComponent,
  type Component,
  type InputComponent,
} from '@/core/index.js';
import { registerChild, withoutParent } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';
import { Icon } from './primitives.js';

registerStyle('switch', `
  .xw-switch { width: 36px; height: 20px; flex: 0 0 36px; padding: 0; border: 0; background: transparent; }
  .xw-switch-track { position: relative; display: block; width: 36px; height: 20px; box-sizing: border-box; border: 1px solid var(--xw-border-strong); border-radius: 999px; background: var(--xw-input); transition: background .16s var(--xw-ease), border-color .16s; }
  .xw-switch-knob { position: absolute; top: 2px; left: 2px; display: block; width: 14px; height: 14px; border-radius: 50%; background: var(--xw-text-faint); transition: transform .18s var(--xw-ease), background .16s; }
  .xw-switch.is-checked .xw-switch-track { border-color: var(--xw-text); background: var(--xw-text); }
  .xw-switch.is-checked .xw-switch-knob { background: var(--xw-bg); transform: translateX(16px); }
  .xw-switch:focus-visible { outline: 2px solid var(--xw-text-faint); outline-offset: 2px; }
`);
export interface SwitchOptions { label: string; checked?: boolean; }
export class SwitchComponent extends ButtonComponent {
  #checked: boolean;
  #onChange: ((checked: boolean) => void) | null = null;
  constructor(options: SwitchOptions) {
    super();
    this.#checked = options.checked ?? false;
    this.className('xw-switch').attr('role', 'switch').attr('aria-label', options.label);
    this.buildChildren(() => {
      const track = Column({ space: 0 }, () => {
        const knob = Text('');
        knob.className('xw-switch-knob');
      });
      track.className('xw-switch-track');
    });
    this.sync();
    this.onClick(() => { this.setChecked(!this.#checked); this.#onChange?.(this.#checked); });
  }
  get checked(): boolean { return this.#checked; }
  setChecked(value: boolean): this {
    if (this.#checked === value) return this;
    this.#checked = value;
    this.sync();
    return this;
  }
  onChange(listener: (checked: boolean) => void): this { this.#onChange = listener; return this; }
  setDisabled(disabled: boolean): this { this.buttonElement.disabled = disabled; return this; }
  private sync(): void { this.toggleClass('is-checked', this.#checked).attr('aria-checked', String(this.#checked)); }
}
export function Switch(options: SwitchOptions): SwitchComponent {
  const control = new SwitchComponent(options);
  registerChild(control);
  return control;
}

registerStyle('segmented', `
  .xw-segmented { position: relative; display: inline-flex; flex: 0 0 auto; align-items: center; padding: 3px; overflow: hidden; border: 1px solid var(--xw-border); border-radius: 999px; background: var(--xw-input); }
  .xw-segmented-thumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: 0; border-radius: 999px; background: var(--xw-text); opacity: 0; pointer-events: none; transition: left .24s var(--xw-ease), width .24s var(--xw-ease), opacity .12s; }
  .xw-segmented.is-measured .xw-segmented-thumb { opacity: 1; }
  .xw-segmented-item { position: relative; z-index: 1; height: 30px; padding: 0 12px; border: 0; border-radius: 999px; background: transparent; color: var(--xw-text-muted); font-size: 11.5px; transition: color .18s; }
  .xw-segmented-item.is-active { color: var(--xw-bg); font-weight: 600; }
  .xw-segmented:not(.is-measured) .xw-segmented-item.is-active { background: var(--xw-text); }
`);
export interface SegmentedOption { value: string; label: string; }
export interface SegmentedOptions { label: string; value: string; options: readonly SegmentedOption[]; }
export class SegmentedComponent extends RowComponent {
  readonly #buttons = new Map<string, ButtonComponent>();
  readonly #thumb: TextComponent;
  #value: string;
  #onChange: ((value: string) => void) | null = null;
  #observer: ResizeObserver | null = null;
  constructor(options: SegmentedOptions) {
    super({ space: 2 });
    this.#value = options.value;
    this.className('xw-segmented').attr('role', 'group').attr('aria-label', options.label);
    let thumb!: TextComponent;
    this.buildChildren(() => {
      thumb = Text(''); thumb.className('xw-segmented-thumb');
      for (const option of options.options) {
        const button = Button(option.label);
        button.className('xw-segmented-item').attr('data-value', option.value);
        button.onClick(() => {
          if (this.#value === option.value) return;
          this.setValue(option.value);
          this.#onChange?.(option.value);
        });
        this.#buttons.set(option.value, button);
      }
    });
    this.#thumb = thumb;
    this.setValue(options.value);
  }
  get value(): string { return this.#value; }
  setValue(value: string): this {
    this.#value = value;
    for (const [option, button] of this.#buttons) {
      const active = option === value;
      button.toggleClass('is-active', active).attr('aria-pressed', String(active));
    }
    this.syncThumb();
    return this;
  }
  onChange(listener: (value: string) => void): this { this.#onChange = listener; return this; }
  setDisabled(disabled: boolean): this { for (const button of this.#buttons.values()) button.buttonElement.disabled = disabled; return this; }
  protected override onMount(): void {
    this.syncThumb();
    if (typeof ResizeObserver !== 'undefined') {
      this.#observer = new ResizeObserver(() => this.syncThumb());
      this.#observer.observe(this.element);
    }
  }
  protected override onUnmount(): void { this.#observer?.disconnect(); this.#observer = null; }
  protected override onDispose(): void { this.#observer?.disconnect(); this.#observer = null; }
  private syncThumb(): void {
    const button = this.#buttons.get(this.#value)?.buttonElement;
    if (button === undefined || this.element.offsetWidth === 0 || button.offsetWidth === 0) return;
    this.#thumb.style('left', `${button.offsetLeft}px`).style('width', `${button.offsetWidth}px`);
    this.className('is-measured');
  }
}
export function Segmented(options: SegmentedOptions): SegmentedComponent {
  const control = new SegmentedComponent(options);
  registerChild(control);
  return control;
}

registerStyle('dropdown', `
  .xw-dropdown { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; border: 1px solid var(--xw-border-strong); border-radius: 9px; background: var(--xw-input); color: var(--xw-text); font-size: 11.5px; }
  .xw-dropdown:hover { background: var(--xw-elevated); }
  .xw-dropdown-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .xw-dropdown-icon { margin-left: auto; color: var(--xw-text-faint); transition: transform .18s var(--xw-ease); }
  .xw-dropdown.is-open .xw-dropdown-icon { transform: rotate(180deg); }
  .xw-dropdown-menu { position: fixed; z-index: 200; display: flex; flex-direction: column; gap: 2px; min-width: 160px; max-width: calc(100vw - 16px); max-height: 240px; padding: 4px; overflow-y: auto; border: 1px solid var(--xw-border-strong); border-radius: 12px; background: var(--xw-elevated); box-shadow: var(--xw-shadow); animation: xw-dropdown-in .16s var(--xw-ease); }
  .xw-dropdown-option { height: 30px; padding: 0 10px; border: 0; border-radius: 7px; background: transparent; color: var(--xw-text-muted); font-size: 11.5px; text-align: left; white-space: nowrap; }
  .xw-dropdown-option:hover, .xw-dropdown-option.is-active { background: var(--xw-active); color: var(--xw-text); }
  @keyframes xw-dropdown-in { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
  .xw-dropdown.is-open .xw-dropdown-icon { transform: rotate(180deg); }
`);
export interface DropdownOption { value: string; label: string; }
export interface DropdownOptions { label: string; value: string; options: readonly DropdownOption[]; testId?: string; }
export class DropdownComponent extends ButtonComponent {
  readonly #label: string;
  readonly #options: readonly DropdownOption[];
  readonly #labelText: TextComponent;
  readonly #testId: string | undefined;
  readonly #buttons = new Map<string, ButtonComponent>();
  #value: string;
  #menu: ColumnComponent | null = null;
  #open = false;
  #disabled = false;
  #onChange: ((value: string) => void) | null = null;
  #removeDocs: (() => void) | null = null;
  constructor(options: DropdownOptions) {
    super();
    this.#label = options.label;
    this.#options = [...options.options];
    this.#value = options.value;
    this.#testId = options.testId;
    this.className('xw-dropdown').attr('role', 'combobox').attr('aria-haspopup', 'listbox').attr('aria-expanded', 'false').attr('aria-label', options.label);
    if (options.testId !== undefined) this.attr('data-testid', options.testId);
    let label!: TextComponent;
    this.buildChildren(() => {
      label = Text(''); label.className('xw-dropdown-value');
      Icon('chevron', 14).className('xw-dropdown-icon');
    });
    this.#labelText = label;
    this.onClick(() => { if (this.#open) this.close(true); else this.open(); });
    this.on('keydown', (event) => {
      const key = event as KeyboardEvent;
      if (key.key === 'ArrowDown' || key.key === 'ArrowUp') { event.preventDefault(); this.open(); }
      else if (key.key === 'Escape') this.close(true);
    });
    this.syncLabel();
  }
  get value(): string { return this.#value; }
  setValue(value: string): this { this.#value = value; this.syncLabel(); return this; }
  onChange(listener: (value: string) => void): this { this.#onChange = listener; return this; }
  setDisabled(disabled: boolean): this { this.#disabled = disabled; this.buttonElement.disabled = disabled; if (disabled) this.close(false); return this; }
  protected override onUnmount(): void { this.teardown(); this.resetTrigger(); }
  protected override onDispose(): void { this.teardown(); }
  private open(): void {
    if (this.#disabled || this.#open) return;
    this.#buttons.clear();
    const menu = withoutParent(() => Column({ space: 2 }, () => {
      for (const option of this.#options) {
        const button = Button(option.label);
        const active = option.value === this.#value;
        button.className('xw-dropdown-option').attr('role', 'option').attr('aria-selected', String(active)).attr('data-value', option.value);
        if (active) button.className('is-active');
        if (this.#testId !== undefined) button.attr('data-testid', `${this.#testId}-option-${option.value}`);
        button.onClick(() => this.select(option.value));
        button.on('keydown', (event) => this.optionKeydown(option.value, event as KeyboardEvent));
        this.#buttons.set(option.value, button);
      }
    }));
    menu.className('xw-dropdown-menu').attr('role', 'listbox').attr('aria-label', this.#label);
    if (this.#testId !== undefined) menu.attr('data-testid', `${this.#testId}-menu`);
    menu.mount(document.body);
    this.#menu = menu;
    this.#open = true;
    this.className('is-open').attr('aria-expanded', 'true');
    const rect = this.element.getBoundingClientRect();
    const top = rect.bottom + 6 + 240 > window.innerHeight ? Math.max(8, rect.top - 246) : rect.bottom + 6;
    const width = Math.max(rect.width, 160);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    menu.style('position', 'fixed').style('left', `${left}px`).style('top', `${top}px`).style('min-width', `${width}px`);
    const selected = this.#buttons.get(this.#value) ?? this.#buttons.values().next().value;
    selected?.buttonElement.focus();
    const pointer = (event: PointerEvent): void => {
      if (event.target instanceof Node && (this.element.contains(event.target) || (this.#menu?.element.contains(event.target) ?? false))) return;
      this.close(false);
    };
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.preventDefault(); this.close(true); } };
    const scroll = (event: Event): void => { if (event.target instanceof Node && (this.#menu?.element.contains(event.target) ?? false)) return; this.close(false); };
    const resize = (): void => this.close(false);
    document.addEventListener('pointerdown', pointer, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    this.#removeDocs = () => {
      document.removeEventListener('pointerdown', pointer, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize);
    };
  }
  private close(restore: boolean): void {
    this.teardown();
    this.resetTrigger();
    if (restore && !this.isDisposed && !this.#disabled) this.buttonElement.focus();
  }
  private teardown(): void { this.#removeDocs?.(); this.#removeDocs = null; this.#menu?.dispose(); this.#menu = null; this.#buttons.clear(); this.#open = false; }
  private resetTrigger(): void { if (!this.isDisposed) this.toggleClass('is-open', false).attr('aria-expanded', 'false'); }
  private select(value: string): void {
    const changed = this.#value !== value;
    this.setValue(value);
    this.close(true);
    if (changed) this.#onChange?.(value);
  }
  private syncLabel(): void { this.#labelText.text(this.#options.find((item) => item.value === this.#value)?.label ?? '请选择'); }
  private optionKeydown(value: string, event: KeyboardEvent): void {
    const values = [...this.#buttons.keys()];
    const index = values.indexOf(value);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = values[(index + (event.key === 'ArrowDown' ? 1 : -1) + values.length) % values.length];
      if (next !== undefined) this.#buttons.get(next)?.buttonElement.focus();
    } else if (event.key === 'Escape') { event.preventDefault(); this.close(true); }
  }
}
export function Dropdown(options: DropdownOptions): DropdownComponent {
  const control = new DropdownComponent(options);
  registerChild(control);
  return control;
}

registerStyle('search', `
  .xw-search { position: relative; display: flex; align-items: center; flex: 1 1 auto; min-width: 0; }
  .xw-search-icon { position: absolute; left: 12px; color: var(--xw-text-faint); pointer-events: none; }
  .xw-search-input { height: 36px; padding: 0 14px 0 34px; border-radius: 999px; font-size: 12px; }
`);
export class SearchFieldComponent extends RowComponent {
  readonly input: InputComponent;
  #onQuery: ((query: string) => void) | null = null;
  constructor(placeholder: string) {
    super();
    this.className('xw-search');
    let input!: InputComponent;
    this.buildChildren(() => {
      const icon = Icon('search', 14); icon.className('xw-search-icon');
      input = Input({ placeholder });
      input.className('xw-search-input').attr('aria-label', placeholder);
    });
    this.input = input;
    input.onInput(() => { this.#onQuery?.(input.value); });
  }
  onQuery(listener: (query: string) => void): this { this.#onQuery = listener; return this; }
  get value(): string { return this.input.value; }
  set value(value: string) { this.input.value = value; }
  clear(): void { this.input.value = ''; this.#onQuery?.(''); }
  focus(): void { this.input.inputElement.focus(); }
}
export function SearchField(placeholder: string): SearchFieldComponent {
  const field = new SearchFieldComponent(placeholder);
  registerChild(field);
  return field;
}

registerStyle('setting', `
  .xw-setting-row { justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--xw-border); }
  .xw-setting-row:last-child { border-bottom: 0; }
  .xw-setting-row.is-stacked { flex-direction: column; align-items: stretch; gap: 8px; }
  .xw-setting-copy { min-width: 0; margin-right: auto; }
  .xw-setting-row.is-stacked .xw-setting-copy { margin-right: 0; }
  .xw-setting-label { color: var(--xw-text); font-size: 12px; }
  .xw-setting-desc { color: var(--xw-text-faint); font-size: 10.5px; line-height: 1.5; }
  .xw-setting-control { flex: 0 0 auto; align-items: center; }
  .xw-setting-row.is-stacked .xw-setting-control { width: 100%; }
  .xw-setting-row.is-stacked .xw-setting-control > * { width: 100%; }
  .xw-settings-section { padding-top: 18px; }
  .xw-settings-section-title { color: var(--xw-text-muted); font-size: 11px; font-weight: 600; }
  .xw-settings-section-desc { color: var(--xw-text-faint); font-size: 10.5px; line-height: 1.5; }
  .xw-settings-section-body { margin-top: 8px; border-top: 1px solid var(--xw-border); }
`);
export interface SettingRowOptions {
  readonly label: string;
  readonly description?: string;
  readonly control: () => Component;
  readonly stacked?: boolean;
}
export class SettingRowComponent extends RowComponent {
  constructor(options: SettingRowOptions) {
    super({ space: 16 });
    this.className('xw-setting-row');
    if (options.stacked === true) this.className('is-stacked').style('flex-direction', 'column').style('align-items', 'stretch');
    this.buildChildren(() => {
      const copy = Column({ space: 3 }, () => {
        Text(options.label).className('xw-setting-label');
        if (options.description !== undefined) Text(options.description).className('xw-setting-desc');
      });
      copy.className('xw-setting-copy');
      const slot = Column({ space: 0 }, () => { options.control(); });
      slot.className('xw-setting-control');
    });
  }
}
export function SettingRow(options: SettingRowOptions): SettingRowComponent {
  const row = new SettingRowComponent(options);
  registerChild(row);
  return row;
}
export function SettingsSection(title: string, description: string | null, children: () => void): ColumnComponent {
  const section = Column({ space: 0 }, () => {
    const head = Column({ space: 3 }, () => {
      Text(title).className('xw-settings-section-title');
      if (description !== null) Text(description).className('xw-settings-section-desc');
    });
    head.className('xw-settings-section-head');
    const body = Column({ space: 0 }, children);
    body.className('xw-settings-section-body');
  });
  section.className('xw-settings-section');
  return section;
}

export interface EditorActionsOptions {
  readonly status: () => string;
  readonly save: () => void;
  readonly cancel: () => void;
  readonly deleteLabel?: string;
  readonly onDelete?: () => void;
  readonly testPrefix: string;
}
registerStyle('editor-actions', `
  .xw-editor-actions { gap: 10px; padding-top: 16px; border-top: 1px solid var(--xw-border); }
  .xw-editor-status { flex: 1 1 auto; color: var(--xw-text-faint); font-size: 11px; }
  .xw-editor-button { height: 32px; padding: 0 14px; border-radius: 9px; font-size: 11.5px; }
  .xw-editor-secondary { border: 1px solid var(--xw-border-strong); color: var(--xw-text); }
  .xw-editor-primary { background: var(--xw-primary); color: var(--xw-primary-text); font-weight: 600; }
  .xw-editor-danger { border: 1px solid color-mix(in srgb, var(--xw-danger) 45%, transparent); color: var(--xw-danger); }
  .xw-editor-button:disabled { opacity: .45; cursor: not-allowed; }
`);
export class EditorActionsComponent extends RowComponent {
  constructor(options: EditorActionsOptions) {
    super({ space: 10 });
    this.className('xw-editor-actions');
    this.buildChildren(() => {
      Text(options.status).className('xw-editor-status');
      if (options.deleteLabel !== undefined && options.onDelete !== undefined) {
        const remove = Button(options.deleteLabel);
        remove.className('xw-editor-button xw-editor-danger').attr('data-testid', `${options.testPrefix}-delete`);
        remove.onClick(() => { options.onDelete?.(); });
      }
      const cancel = Button('取消');
      cancel.className('xw-editor-button xw-editor-secondary').attr('data-testid', `${options.testPrefix}-cancel`);
      cancel.onClick(() => { options.cancel(); });
      const save = Button('保存');
      save.className('xw-editor-button xw-editor-primary').attr('data-testid', `${options.testPrefix}-save`);
      save.onClick(() => { options.save(); });
      this.saveButton = save;
      this.cancelButton = cancel;
    });
  }
  saveButton!: ButtonComponent;
  cancelButton!: ButtonComponent;
}
export function EditorActions(options: EditorActionsOptions): EditorActionsComponent {
  const actions = new EditorActionsComponent(options);
  registerChild(actions);
  return actions;
}
