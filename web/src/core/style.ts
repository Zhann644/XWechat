const pendingStyles = new Map<string, string>();

/**
 * 元件在模块顶层登记自己的样式。
 * 只插入一次；class 名必须带元件前缀，避免跨元件污染。
 */
export function registerStyle(key: string, css: string): void {
  if (pendingStyles.has(key)) {
    return;
  }
  pendingStyles.set(key, css);
  if (typeof document !== 'undefined') {
    installStyleElement(key, css);
  }
}

/** 在入口启动时统一安装；document 尚不存在时由调用方决定时机。 */
export function installRegisteredStyles(doc: Document = document): void {
  for (const [key, css] of pendingStyles) {
    installStyleElement(key, css, doc);
  }
}

function installStyleElement(
  key: string,
  css: string,
  doc: Document = document,
): void {
  if (doc.querySelector(`style[data-xw-style="${key}"]`) !== null) {
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute('data-xw-style', key);
  style.textContent = css;
  doc.head.appendChild(style);
}
