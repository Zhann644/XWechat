import assert from 'node:assert/strict';
import './dom.js';

export const tick = async (ms = 0): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

export function query<T extends Element = Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  assert.ok(element, `Missing element: ${selector}`);
  return element;
}

export function click(element: Element): void {
  assert.ok(element instanceof HTMLElement, 'Element is not clickable.');
  element.click();
}
