import { Component, type Size } from '@/core/component.js';

export type TextAlign = 'left' | 'right' | 'center' | 'justify';
export type TextTransform = 'none' | 'capitalize' | 'uppercase' | 'lowercase';
export type WhiteSpace = 'normal' | 'nowrap' | 'pre' | 'pre-wrap' | 'pre-line';
export type WordBreak = 'normal' | 'break-all' | 'keep-all' | 'break-word';
export type OverflowWrap = 'normal' | 'anywhere' | 'break-word';
export type TextOverflow = 'clip' | 'ellipsis';
export type TextDecoration = 'none' | 'underline' | 'line-through' | 'overline';

/** Text / TextArea 共用的排版链式方法。 */
export abstract class TypographyComponent extends Component {
  protected constructor(tag: string) {
    super(tag);
  }

  fontSize(size: Size): this {
    return this.style('font-size', size);
  }

  fontWeight(weight: number | string): this {
    return this.style('font-weight', String(weight));
  }

  fontFamily(family: string): this {
    return this.style('font-family', family);
  }

  /** 数字按 CSS 无单位行高处理；需要像素时传 `'20px'`。 */
  lineHeight(value: number | string): this {
    return this.style(
      'line-height',
      typeof value === 'number' ? String(value) : value,
    );
  }

  letterSpacing(value: Size): this {
    return this.style('letter-spacing', value);
  }

  color(value: string): this {
    return this.style('color', value);
  }

  textAlign(value: TextAlign): this {
    return this.style('text-align', value);
  }

  textTransform(value: TextTransform): this {
    return this.style('text-transform', value);
  }

  whiteSpace(value: WhiteSpace): this {
    return this.style('white-space', value);
  }

  wordBreak(value: WordBreak): this {
    return this.style('word-break', value);
  }

  overflowWrap(value: OverflowWrap): this {
    return this.style('overflow-wrap', value);
  }

  textOverflow(value: TextOverflow): this {
    return this.style('text-overflow', value);
  }

  textDecoration(value: TextDecoration): this {
    return this.style('text-decoration', value);
  }

  ellipsis(): this {
    return this.style('overflow', 'hidden')
      .style('white-space', 'nowrap')
      .style('text-overflow', 'ellipsis');
  }
}
