import './dom.js';

export const tick = async (ms = 0): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

export function query<T extends Element = Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  if (element === null) throw new Error(`Missing element: ${selector}`);
  return element;
}

export function click(element: Element): void {
  if (!(element instanceof HTMLElement)) throw new Error('Element is not clickable.');
  element.click();
}
