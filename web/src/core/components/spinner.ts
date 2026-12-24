import { Component } from '@/core/component.js';
import { registerStyle } from '@/core/style.js';

registerStyle(
  'spinner',
  `
  .xw-spinner {
    display: inline-block;
    flex: 0 0 auto;
    width: 16px;
    height: 16px;
    border: 2px solid var(--xw-border-strong);
    border-top-color: var(--xw-text);
    border-radius: 50%;
    animation: xw-spinner-rotate 800ms linear infinite;
  }
  @keyframes xw-spinner-rotate {
    to { transform: rotate(360deg); }
  }
  `,
);

export class SpinnerComponent extends Component {
  constructor() {
    super('span');
    this.className('xw-spinner')
      .attr('role', 'status')
      .attr('aria-label', '加载中');
  }

  size(size: number): this {
    return this.width(size).height(size);
  }
}

export function Spinner(): SpinnerComponent {
  return new SpinnerComponent();
}
