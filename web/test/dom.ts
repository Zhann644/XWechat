import { Window } from 'happy-dom';

const browserWindow = new Window();

Object.assign(globalThis, {
  window: browserWindow,
  document: browserWindow.document,
  HTMLElement: browserWindow.HTMLElement,
  HTMLButtonElement: browserWindow.HTMLButtonElement,
  HTMLDivElement: browserWindow.HTMLDivElement,
  HTMLInputElement: browserWindow.HTMLInputElement,
  HTMLParagraphElement: browserWindow.HTMLParagraphElement,
  HTMLSpanElement: browserWindow.HTMLSpanElement,
  HTMLTextAreaElement: browserWindow.HTMLTextAreaElement,
});

/** 创建 happy-dom Event，并收窄成全局 DOM Event 类型。 */
export function createEvent(type: string): Event {
  return new browserWindow.Event(type) as unknown as Event;
}

/** 只覆盖测试会用到的字段，避免与 happy-dom 的 KeyboardEvent 类型冲突。 */
export interface KeyboardEventInitLike {
  key?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
}

/** 创建 happy-dom KeyboardEvent，并收窄成全局 DOM KeyboardEvent 类型。 */
export function createKeyboardEvent(
  type: string,
  init: KeyboardEventInitLike = {},
): KeyboardEvent {
  return new browserWindow.KeyboardEvent(
    type,
    init,
  ) as unknown as KeyboardEvent;
}
