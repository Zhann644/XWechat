const THEME_CSS = `
:root {
  color-scheme: dark;
  --xw-bg: #09090b;
  --xw-panel: #141416;
  --xw-elevated: #19191c;
  --xw-input: #0d0d0f;
  --xw-text: #f2f2f4;
  --xw-text-muted: #9a9aa3;
  --xw-text-faint: #686871;
  --xw-border: rgba(255, 255, 255, 0.07);
  --xw-border-strong: rgba(255, 255, 255, 0.13);
  --xw-hover: rgba(255, 255, 255, 0.045);
  --xw-active: rgba(255, 255, 255, 0.075);
  --xw-focus: rgba(255, 255, 255, 0.34);
  --xw-overlay: rgba(0, 0, 0, 0.55);
  --xw-danger: #d17a7a;
  --xw-danger-hover: #e08c8c;
  --xw-danger-active: #bd6868;
  --xw-danger-disabled: rgba(209, 122, 122, 0.4);
  --xw-primary: #f0f0f1;
  --xw-primary-hover: #ffffff;
  --xw-primary-active: #d4d4d8;
  --xw-primary-disabled: #6f6f76;
  --xw-primary-text: #111113;
  --xw-primary-soft: rgba(240, 240, 241, 0.1);
  --xw-primary-border: rgba(240, 240, 241, 0.28);
  --xw-primary-ring: rgba(240, 240, 241, 0.38);
  --xw-shadow: 0 24px 80px rgba(0, 0, 0, 0.5);
  --xw-ease: cubic-bezier(0.22, 0.61, 0.36, 1);
  --xw-duration: 0.2s;
}

* { box-sizing: border-box; }
html, body { height: 100%; }
body {
  margin: 0;
  overflow: hidden;
  background: var(--xw-bg);
  color: var(--xw-text);
  font-family: system-ui, -apple-system, 'Segoe UI', 'PingFang SC', sans-serif;
  font-size: 13px;
  -webkit-font-smoothing: antialiased;
}
button, input, textarea { font: inherit; }
button { color: inherit; }
::selection { background: rgba(255, 255, 255, 0.16); }

* {
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
}
*::-webkit-scrollbar { width: 6px; height: 6px; }
*::-webkit-scrollbar-track { background: transparent; }
*::-webkit-scrollbar-thumb {
  border: 1px solid transparent;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  background-clip: content-box;
}
*::-webkit-scrollbar-button { display: none; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
  }
}
`;

export function installTheme(doc: Document = document): void {
  if (doc.querySelector('style[data-xw-theme]')) return;
  const style = doc.createElement('style');
  style.setAttribute('data-xw-theme', '');
  style.textContent = THEME_CSS;
  doc.head.appendChild(style);
}
