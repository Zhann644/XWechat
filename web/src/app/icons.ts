/** 界面用到的线性图标；只使用 currentColor，不引入图标库。 */
export type IconName =
  | 'chat'
  | 'gear'
  | 'search'
  | 'menu'
  | 'plus'
  | 'send'
  | 'users'
  | 'close';

const PATHS: Record<IconName, string> = {
  chat: [
    '<path d="M20.5 11.5a8.5 8.5 0 0 1-12.28 7.55L3 20.5l1.45-5.15A8.5 8.5 0 1 1 20.5 11.5Z"/>',
    '<path d="M8.5 10.5h7"/>',
    '<path d="M8.5 14h4.5"/>',
  ].join(''),
  gear: [
    '<circle cx="12" cy="12" r="3"/>',
    '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  ].join(''),
  search: [
    '<circle cx="11" cy="11" r="6.5"/>',
    '<path d="m16 16 4 4"/>',
  ].join(''),
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h10"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  send: [
    '<path d="m4 4 16 8-16 8 3-8-3-8Z"/>',
    '<path d="M7 12h13"/>',
  ].join(''),
  users: [
    '<path d="M16 20v-1.4A3.6 3.6 0 0 0 12.4 15H7.6A3.6 3.6 0 0 0 4 18.6V20"/>',
    '<circle cx="10" cy="8" r="3.2"/>',
    '<path d="M20 20v-1.4a3.6 3.6 0 0 0-2.7-3.47"/>',
    '<path d="M15.4 5.2a3.2 3.2 0 0 1 0 5.6"/>',
  ].join(''),
  close: '<path d="m6 6 12 12"/><path d="M18 6 6 18"/>',
};

/** 生成一段内联 SVG 字符串（内容来自本文件的常量，可安全写入 innerHTML）。 */
export function iconSvg(name: IconName, size = 18): string {
  return [
    `<svg class="xw-icon-svg" width="${size}" height="${size}" viewBox="0 0 24 24"`,
    ' fill="none" stroke="currentColor" stroke-width="1.6"',
    ' stroke-linecap="round" stroke-linejoin="round"',
    ' aria-hidden="true" focusable="false">',
    PATHS[name],
    '</svg>',
  ].join('');
}

/** 创建可直接 append 到容器里的图标 span。 */
export function createIcon(name: IconName, size = 18): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'xw-icon';
  span.innerHTML = iconSvg(name, size);
  return span;
}
