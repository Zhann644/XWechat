import {
  Input,
  Row,
  RowComponent,
  type InputComponent,
} from '../../index.js';
import { registerChild } from '../../component.js';
import { Icon } from './icon.js';

/** 搜索框：图标 + Input + DOM 结构与 class 的封装。 */
export class SearchFieldComponent extends RowComponent {
  readonly input: InputComponent;
  #onQuery: ((query: string) => void) | null = null;

  constructor(placeholder: string) {
    super({ space: 0 });
    this.className('xw-search').attr('data-testid', 'search');

    let input!: InputComponent;
    this.buildChildren(() => {
      const icon = Row({ space: 0 }, () => {
        Icon('search', 15);
      });
      icon.className('xw-search-icon');

      input = Input({ placeholder });
      input
        .className('xw-search-input')
        .attr('data-testid', 'search-input')
        .attr('aria-label', placeholder);
    });

    this.input = input;
    input.onInput(() => {
      this.#onQuery?.(input.value);
    });
  }

  /** 添加查询监听；重复调用会替换上一个监听。 */
  onQuery(listener: (query: string) => void): this {
    this.#onQuery = listener;
    return this;
  }

  get value(): string {
    return this.input.value;
  }

  set value(value: string) {
    this.input.value = value;
  }

  clear(): void {
    this.input.value = '';
    this.#onQuery?.('');
  }

  focus(): void {
    this.input.inputElement.focus();
  }
}

export function SearchField(placeholder: string): SearchFieldComponent {
  const field = new SearchFieldComponent(placeholder);
  registerChild(field);
  return field;
}
