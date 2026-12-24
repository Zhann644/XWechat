import { Component, type Size } from '@/core/component.js';
import {
  IconButton,
  type IconButtonComponent,
} from '@/core/components/icon-button.js';
import { Column, type ColumnComponent } from '@/core/components/layout.js';
import { registerStyle } from '@/core/style.js';

const CLOSE_DURATION = 180;

registerStyle(
  'modal',
  `
  .xw-modal {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 24px;
    border: 0;
    background: transparent;
    color: var(--xw-text);
    overflow: hidden;
    opacity: 0;
  }
  .xw-modal[open] {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .xw-modal::backdrop {
    background: var(--xw-overlay);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
  }
  .xw-modal.is-open {
    animation: xw-modal-fade-in var(--xw-duration) var(--xw-ease) forwards;
  }
  .xw-modal.is-open::backdrop {
    animation: xw-modal-fade-in var(--xw-duration) var(--xw-ease) forwards;
  }
  .xw-modal.is-closing {
    animation: xw-modal-fade-out ${CLOSE_DURATION}ms ease-in forwards;
  }
  .xw-modal.is-closing::backdrop {
    animation: xw-modal-fade-out ${CLOSE_DURATION}ms ease-in forwards;
  }
  .xw-modal-panel {
    position: relative;
    display: flex;
    flex-direction: column;
    width: min(480px, 100%);
    max-width: calc(100vw - 48px);
    height: min(560px, calc(100vh - 48px));
    max-height: calc(100vh - 48px);
    border: 1px solid var(--xw-border-strong);
    border-radius: 18px;
    background: var(--xw-panel);
    box-shadow: var(--xw-shadow);
    overflow: hidden;
    opacity: 0;
    transform: translateY(10px) scale(0.97);
  }
  .xw-modal.is-open .xw-modal-panel {
    animation: xw-modal-panel-in var(--xw-duration) var(--xw-ease) forwards;
  }
  .xw-modal.is-closing .xw-modal-panel {
    animation: xw-modal-panel-out ${CLOSE_DURATION}ms ease-in forwards;
  }
  .xw-modal-content {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 28px 24px 24px;
  }
  @keyframes xw-modal-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  @keyframes xw-modal-fade-out {
    from { opacity: 1; }
    to { opacity: 0; }
  }
  @keyframes xw-modal-panel-in {
    from { opacity: 0; transform: translateY(10px) scale(0.97); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes xw-modal-panel-out {
    from { opacity: 1; transform: translateY(0) scale(1); }
    to { opacity: 0; transform: translateY(10px) scale(0.97); }
  }
  `,
);

export class ModalComponent extends Component {
  readonly #panel: ColumnComponent;
  readonly #content: ColumnComponent;
  readonly #closeButton: IconButtonComponent;
  #open = true;
  #closeOnEscape = true;
  #closeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(content: Component) {
    super('dialog');
    this.className('xw-modal');

    const body = Column(content).className('xw-modal-content');
    const closeButton = IconButton('close', '关闭')
      .size(32)
      .iconSize(18)
      .position('absolute')
      .top(10)
      .right(10)
      .attr('data-testid', 'modal-close');
    closeButton.onClick(() => this.close());

    const panel = Column(body, closeButton)
      .className('xw-modal-panel');
    this.#panel = panel;
    this.#content = body;
    this.#closeButton = closeButton;

    this.addChild(panel);
    this.mount();
    this.on('cancel', (event) => {
      event.preventDefault();
      if (this.#closeOnEscape) this.close();
    });
    this.showModal();
    this.toggleClass('is-open', true);
  }

  get isOpen(): boolean {
    return this.#open;
  }

  panelWidth(size: Size): this {
    this.#panel.width(size);
    return this;
  }

  panelHeight(size: Size): this {
    this.#panel.height(size);
    return this;
  }

  contentPadding(size: Size): this {
    this.#content.padding(size);
    return this;
  }

  showClose(show = true): this {
    this.#closeButton.display(show ? 'inline-flex' : 'none');
    return this;
  }

  closeOnEscape(enabled = true): this {
    this.#closeOnEscape = enabled;
    return this;
  }

  close(): this {
    if (!this.#open || this.isDisposed) return this;
    this.#open = false;
    this.toggleClass('is-open', false);
    this.toggleClass('is-closing', true);
    this.#closeTimer = setTimeout(() => {
      this.#closeTimer = undefined;
      this.toggleClass('is-closing', false);
      this.dispose();
    }, CLOSE_DURATION);
    return this;
  }

  protected override onUnmount(): void {
    const dialog = this.element as HTMLDialogElement;
    if (dialog.open) dialog.close();
  }

  protected override onDispose(): void {
    if (this.#closeTimer !== undefined) {
      clearTimeout(this.#closeTimer);
      this.#closeTimer = undefined;
    }
  }

  private showModal(): void {
    const dialog = this.element as HTMLDialogElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
}

export function Modal(content: Component): ModalComponent {
  return new ModalComponent(content);
}
