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
});

/** 创建 happy-dom Event，并收窄成全局 DOM Event 类型。 */
export function createEvent(type: string): Event {
  return new browserWindow.Event(type) as unknown as Event;
}
