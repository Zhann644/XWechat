import './dom.js';
import { createApp, type AppHandle } from '../src/app/app.js';
import { installRegisteredStyles } from '../src/core/style.js';
import { installTheme } from '../src/ui/theme.js';

export const tick = async (ms = 0): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

export interface MountedApp {
  readonly app: AppHandle;
  readonly parent: HTMLElement;
}

export async function mountApp(): Promise<MountedApp> {
  installTheme();
  installRegisteredStyles();
  const app = createApp();
  const parent = document.createElement('div');
  document.body.append(parent);
  app.mount(parent);
  await app.ready;
  await tick();
  return { app, parent };
}

export function query<T extends Element = Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  if (element === null) throw new Error(`Missing element: ${selector}`);
  return element;
}

export function queryAll<T extends Element = Element>(
  root: ParentNode,
  selector: string,
): readonly T[] {
  return [...root.querySelectorAll<T>(selector)];
}

export function inputText(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

export function click(element: Element): void {
  if (!(element instanceof HTMLElement)) throw new Error('Element is not clickable.');
  element.click();
}
