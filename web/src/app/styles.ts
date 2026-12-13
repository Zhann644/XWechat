/**
 * 界面样式与主题变量。
 *
 * 颜色只在这里的 :root 中定义，组件代码通过 CSS class 消费变量。
 * 第一版固定深色，不跟随系统浅色主题。
 */

export const APP_STYLES = `
:root {
  color-scheme: dark;

  --xw-bg: #09090b;
  --xw-titlebar: #0f0f11;
  --xw-panel: #141416;
  --xw-sidebar: #121214;
  --xw-elevated: #19191c;
  --xw-input: #0d0d0f;
  --xw-bubble: #1b1b1e;
  --xw-bubble-text: #e7e7ea;
  --xw-bubble-mine: #f0f0f1;
  --xw-bubble-mine-text: #111113;

  --xw-text: #f2f2f4;
  --xw-text-muted: #9a9aa3;
  --xw-text-faint: #686871;

  --xw-border: rgba(255, 255, 255, 0.07);
  --xw-border-strong: rgba(255, 255, 255, 0.13);
  --xw-hover: rgba(255, 255, 255, 0.045);
  --xw-active: rgba(255, 255, 255, 0.075);
  --xw-focus: rgba(255, 255, 255, 0.34);
  --xw-overlay: rgba(0, 0, 0, 0.55);
  --xw-highlight: rgba(255, 255, 255, 0.025);
  --xw-selection: rgba(255, 255, 255, 0.16);

  --xw-primary: #f5f5f6;
  --xw-primary-hover: #ffffff;
  --xw-primary-text: #101012;

  --xw-success: #71c69a;
  --xw-warning: #d8b26a;
  --xw-danger: #d17a7a;

  --xw-scrollbar: rgba(255, 255, 255, 0.12);
  --xw-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);

  --xw-radius-lg: 18px;
  --xw-radius-md: 11px;
  --xw-radius-sm: 8px;
  --xw-font: 'Inter', 'SF Pro Text', -apple-system, BlinkMacSystemFont,
    'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
}

* {
  box-sizing: border-box;
}

html,
body {
  height: 100%;
  margin: 0;
}

body {
  overflow: hidden;
  background: var(--xw-bg);
  color: var(--xw-text);
  font-family: var(--xw-font);
  font-size: 14px;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

button,
input,
textarea {
  font: inherit;
}

button {
  cursor: pointer;
}

::selection {
  background: var(--xw-selection);
}

:focus-visible {
  outline: 2px solid var(--xw-focus);
  outline-offset: 2px;
}

#app {
  height: 100vh;
  height: 100dvh;
  min-height: 0;
}

.xw-app {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--xw-bg);
  color: var(--xw-text);
}

.xw-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.xw-icon-svg {
  display: block;
}

/* 图标按钮 */

.xw-icon-button {
  display: inline-flex;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--xw-radius-sm);
  background: transparent;
  color: var(--xw-text-muted);
  line-height: 0;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.xw-icon-button:hover {
  border-color: var(--xw-border);
  background: var(--xw-hover);
  color: var(--xw-text);
}

.xw-icon-button:active {
  background: var(--xw-active);
}

/* 最左侧窄导航栏 */

.xw-rail {
  position: relative;
  z-index: 5;
  display: flex;
  width: 56px;
  flex: 0 0 56px;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  min-height: 0;
  padding: 10px 0 12px;
  border-right: 1px solid var(--xw-border);
  background: var(--xw-titlebar);
}

.xw-rail-top,
.xw-rail-bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.xw-rail-button {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  color: var(--xw-text-muted);
}

.xw-rail-button.is-active {
  border-color: var(--xw-border);
  background: var(--xw-active);
  color: var(--xw-text);
}

.xw-rail-settings {
  width: 42px;
  height: 42px;
  border-radius: 13px;
}

.xw-rail-account {
  width: 36px;
  height: 36px;
  border-radius: 12px;
}

/* 主内容区：平铺 */

.xw-main {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 1 1 auto;
  flex-direction: row;
  min-height: 0;
  overflow: hidden;
  background: var(--xw-panel);
}

.xw-drawer-backdrop {
  position: absolute;
  z-index: 10;
  display: none;
  inset: 0;
  background: var(--xw-overlay);
}

/* 左侧会话栏 */

.xw-sidebar {
  position: relative;
  z-index: 20;
  display: flex;
  width: 288px;
  flex: 0 0 288px;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--xw-border);
  background: var(--xw-sidebar);
}

.xw-sidebar-top {
  flex: 0 0 auto;
  padding: 12px 12px 10px;
}

.xw-search {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

.xw-search-icon {
  position: absolute;
  top: 50%;
  left: 12px;
  z-index: 1;
  display: inline-flex;
  color: var(--xw-text-faint);
  pointer-events: none;
  transform: translateY(-50%);
}

.xw-search-input {
  width: 100%;
  height: 38px;
  padding: 0 14px 0 35px;
  border: 1px solid var(--xw-border);
  border-radius: 999px;
  outline: none;
  background: var(--xw-input);
  color: var(--xw-text);
  font-size: 12.5px;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.xw-search-input::placeholder {
  color: var(--xw-text-faint);
}

.xw-search-input:focus {
  border-color: var(--xw-border-strong);
  background: var(--xw-elevated);
}

.xw-add-group-button {
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--xw-primary);
  color: var(--xw-primary-text);
}

.xw-add-group-button:hover {
  border-color: transparent;
  background: var(--xw-primary-hover);
  color: var(--xw-primary-text);
}

.xw-add-group-button:active {
  background: var(--xw-primary);
}

.xw-conversation-list {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  padding: 2px 8px 12px;
  overflow-y: auto;
}

.xw-conversation-list::-webkit-scrollbar,
.xw-messages::-webkit-scrollbar,
.xw-composer-input::-webkit-scrollbar {
  width: 6px;
  height: 6px;
  background: transparent;
}

.xw-conversation-list::-webkit-scrollbar-button,
.xw-messages::-webkit-scrollbar-button,
.xw-composer-input::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}

.xw-conversation-list::-webkit-scrollbar-track,
.xw-messages::-webkit-scrollbar-track,
.xw-composer-input::-webkit-scrollbar-track {
  border: 0;
  background: transparent;
}

.xw-conversation-list::-webkit-scrollbar-thumb,
.xw-messages::-webkit-scrollbar-thumb,
.xw-composer-input::-webkit-scrollbar-thumb {
  border: 0;
  border-radius: 999px;
  background-color: var(--xw-scrollbar);
}

@supports not selector(::-webkit-scrollbar) {
  .xw-conversation-list,
  .xw-messages,
  .xw-composer-input {
    scrollbar-width: thin;
    scrollbar-color: var(--xw-scrollbar) transparent;
  }
}

.xw-conversation {
  flex: 0 0 auto;
  padding: 10px;
  border: 1px solid transparent;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.xw-conversation:hover {
  background: var(--xw-hover);
}

.xw-conversation:focus-visible {
  border-color: var(--xw-border-strong);
}

.xw-conversation.is-active {
  border-color: var(--xw-border);
  background: var(--xw-active);
}

.xw-avatar {
  display: flex;
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--xw-border);
  border-radius: 12px;
  background: var(--xw-elevated);
  color: var(--xw-text);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.xw-conversation-body {
  flex: 1 1 auto;
  gap: 3px;
  min-width: 0;
}

.xw-conversation-name {
  overflow: hidden;
  color: var(--xw-text);
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.xw-conversation-preview {
  overflow: hidden;
  color: var(--xw-text-faint);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.xw-conversation-meta {
  flex: 0 0 auto;
  align-self: flex-start;
  align-items: flex-end;
  gap: 5px;
  padding-top: 1px;
}

.xw-conversation-time {
  color: var(--xw-text-faint);
  font-size: 10px;
}

.xw-unread-badge {
  display: inline-flex;
  min-width: 17px;
  height: 17px;
  align-items: center;
  justify-content: center;
  align-self: flex-end;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--xw-primary);
  color: var(--xw-primary-text);
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1;
  text-align: center;
}

.xw-list-empty {
  padding: 28px 12px;
  color: var(--xw-text-faint);
  font-size: 12px;
  text-align: center;
}

/* 聊天区 */

.xw-chat {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--xw-panel);
}

.xw-chat-header {
  flex: 0 0 66px;
  height: 66px;
  padding: 0 20px;
  border-bottom: 1px solid var(--xw-border);
}

.xw-chat-identity {
  min-width: 0;
  margin-right: auto;
}

.xw-avatar-lg {
  width: 34px;
  height: 34px;
  flex-basis: 34px;
  border-radius: 10px;
  font-size: 12px;
}

.xw-chat-title-group {
  min-width: 0;
  gap: 3px;
}

.xw-chat-title {
  overflow: hidden;
  color: var(--xw-text);
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.xw-chat-members {
  flex: 0 0 auto;
  padding: 6px 10px;
  border: 1px solid var(--xw-border);
  border-radius: 999px;
  color: var(--xw-text-faint);
  font-size: 10.5px;
}

.xw-messages {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  padding: 24px 24px 12px;
  overflow-y: auto;
}

.xw-messages.is-empty {
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.xw-day-divider {
  align-self: center;
  padding: 2px 8px;
  color: var(--xw-text-faint);
  font-size: 10.5px;
}

.xw-message {
  max-width: min(560px, 82%);
}

.xw-message.is-mine {
  align-self: flex-end;
  flex-direction: row-reverse;
}

.xw-avatar-sm {
  width: 28px;
  height: 28px;
  flex-basis: 28px;
  border-radius: 9px;
  font-size: 10px;
}

.xw-message-body {
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}

.xw-message.is-mine .xw-message-body {
  align-items: flex-end;
}

.xw-message-author {
  color: var(--xw-text-faint);
  font-size: 10.5px;
}

.xw-bubble {
  display: block;
  max-width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--xw-border);
  border-radius: 13px;
  background: var(--xw-bubble);
  color: var(--xw-bubble-text);
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.xw-message.is-mine .xw-bubble {
  border-color: transparent;
  background: var(--xw-bubble-mine);
  color: var(--xw-bubble-mine-text);
}

.xw-message-time {
  color: var(--xw-text-faint);
  font-size: 10px;
}

/* 空状态 */

.xw-empty {
  max-width: 320px;
  margin: auto;
  align-items: center;
  text-align: center;
}

.xw-empty-icon {
  display: flex;
  width: 56px;
  height: 56px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--xw-border);
  border-radius: 16px;
  background: var(--xw-highlight);
  color: var(--xw-text-muted);
}

.xw-empty-title {
  margin-top: 16px;
  color: var(--xw-text);
  font-size: 14px;
  font-weight: 600;
}

.xw-empty-desc {
  margin-top: 7px;
  color: var(--xw-text-faint);
  font-size: 12px;
  line-height: 1.7;
}

.xw-empty-action {
  height: 34px;
  margin-top: 16px;
  padding: 0 14px;
  border: 1px solid var(--xw-border-strong);
  border-radius: 9px;
  background: transparent;
  color: var(--xw-text);
  font-size: 12px;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.xw-empty-action:hover {
  background: var(--xw-hover);
}

/* 输入区 */

.xw-composer {
  flex: 0 0 auto;
  padding: 12px 16px 16px;
  border-top: 1px solid var(--xw-border);
}

.xw-composer-field {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
}

.xw-composer-box {
  width: 100%;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--xw-border);
  border-radius: 22px;
  background: var(--xw-input);
  transition: background 0.15s ease, border-color 0.15s ease;
}

.xw-composer-box:focus-within {
  border-color: var(--xw-border-strong);
  background: var(--xw-elevated);
}

.xw-composer-input {
  width: 100%;
  min-height: 44px;
  max-height: 160px;
  padding: 12px 50px 12px 16px;
  border: 0;
  border-radius: 0;
  outline: none;
  background: transparent;
  color: var(--xw-text);
  font-size: 13px;
  line-height: 1.4;
  overflow-y: hidden;
  resize: none;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.xw-composer-input::placeholder {
  color: var(--xw-text-faint);
}

.xw-send-button {
  position: absolute;
  right: 6px;
  bottom: 6px;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--xw-primary);
  color: var(--xw-primary-text);
  transition: background 0.15s ease, color 0.15s ease, transform 0.12s ease;
}

.xw-send-button:hover:not(:disabled) {
  border-color: transparent;
  background: var(--xw-primary-hover);
  color: var(--xw-primary-text);
}

.xw-send-button:active:not(:disabled) {
  transform: scale(0.96);
}

.xw-send-button:disabled {
  border-color: transparent;
  background: var(--xw-elevated);
  color: var(--xw-text-faint);
  cursor: not-allowed;
}

/* 设置弹窗 */

.xw-settings-overlay {
  position: absolute;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  inset: 0;
  padding: 24px;
  background: var(--xw-overlay);
  backdrop-filter: blur(4px);
}

.xw-settings-overlay.is-hidden {
  display: none;
}

.xw-settings-dialog {
  width: min(460px, 100%);
  max-height: min(700px, 100%);
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--xw-border-strong);
  border-radius: 20px;
  background: var(--xw-elevated);
  box-shadow: var(--xw-shadow);
}

.xw-settings-head {
  flex: 0 0 auto;
  justify-content: space-between;
  padding: 18px 20px;
  border-bottom: 1px solid var(--xw-border);
}

.xw-settings-title-group {
  min-width: 0;
  margin-right: auto;
}

.xw-settings-title {
  color: var(--xw-text);
  font-size: 15px;
  font-weight: 600;
}

.xw-settings-subtitle {
  color: var(--xw-text-faint);
  font-size: 10.5px;
}

.xw-settings-body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 0 20px 20px;
  overflow-y: auto;
  scrollbar-color: var(--xw-scrollbar) transparent;
  scrollbar-width: thin;
}

.xw-settings-section {
  padding-top: 18px;
}

.xw-settings-section-head {
  padding-bottom: 8px;
}

.xw-settings-section-title {
  color: var(--xw-text-muted);
  font-size: 11px;
  font-weight: 600;
}

.xw-settings-section-desc {
  color: var(--xw-text-faint);
  font-size: 10.5px;
  line-height: 1.5;
}

.xw-settings-section-body {
  border-top: 1px solid var(--xw-border);
}

.xw-setting-row {
  justify-content: space-between;
  gap: 16px;
  padding: 13px 0;
  border-bottom: 1px solid var(--xw-border);
}

.xw-setting-row:last-child {
  border-bottom: 0;
}

.xw-setting-copy {
  min-width: 0;
  margin-right: auto;
}

.xw-setting-label {
  color: var(--xw-text);
  font-size: 12px;
}

.xw-setting-description {
  color: var(--xw-text-faint);
  font-size: 10.5px;
  line-height: 1.5;
}

.xw-setting-value {
  color: var(--xw-text-muted);
  font-size: 11.5px;
}

.xw-switch {
  display: inline-flex;
  flex: 0 0 36px;
  width: 36px;
  height: 20px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.xw-switch-track {
  position: relative;
  width: 36px;
  height: 20px;
  box-sizing: border-box;
  border: 1px solid var(--xw-border-strong);
  border-radius: 999px;
  background: var(--xw-input);
  transition: background 0.15s ease, border-color 0.15s ease;
}

.xw-switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  background: var(--xw-text-faint);
  transition: transform 0.15s ease, background 0.15s ease;
}

.xw-switch.is-checked .xw-switch-track {
  border-color: var(--xw-text);
  background: var(--xw-text);
}

.xw-switch.is-checked .xw-switch-knob {
  background: var(--xw-bg);
  transform: translateX(16px);
}

.xw-switch:focus-visible {
  outline: 2px solid var(--xw-text-faint);
  outline-offset: 2px;
}

.xw-segmented {
  flex: 0 0 auto;
  padding: 2px;
  border: 1px solid var(--xw-border);
  border-radius: 9px;
  background: var(--xw-input);
}

.xw-segmented-item {
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--xw-text-faint);
  font-size: 11px;
}

.xw-segmented-item.is-active {
  background: var(--xw-active);
  color: var(--xw-text);
}

.xw-app.xw-compact .xw-conversation {
  padding: 7px 8px;
}

.xw-app.xw-compact .xw-messages {
  gap: 10px;
  padding-top: 16px;
}

.xw-app.xw-compact .xw-chat-header {
  flex-basis: 56px;
  height: 56px;
}

/* 模块宿主与状态 */

.xw-module-host {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  flex-direction: row;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.xw-module-host > .xw-empty {
  align-self: center;
  margin: auto;
}

.xw-chat-info-button {
  flex: 0 0 auto;
}

.xw-icon-button:disabled,
.xw-add-group-button:disabled {
  background: transparent;
  color: var(--xw-text-faint);
  cursor: not-allowed;
  opacity: 0.5;
}

.xw-add-group-button:disabled:hover {
  border-color: transparent;
  background: var(--xw-elevated);
  color: var(--xw-text-faint);
}

.xw-connection-banner {
  flex: 0 0 auto;
  padding: 8px 16px;
  border-bottom: 1px solid var(--xw-border);
  background: var(--xw-elevated);
  color: var(--xw-text-muted);
  font-size: 11.5px;
}

.xw-connection-label {
  color: var(--xw-text);
  font-weight: 600;
}

.xw-connection-detail {
  flex: 1 1 auto;
  overflow: hidden;
  color: var(--xw-text-faint);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.xw-connection-retry {
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--xw-border-strong);
  border-radius: 7px;
  background: transparent;
  color: var(--xw-text);
  font-size: 10.5px;
}

.xw-connection-retry:hover {
  background: var(--xw-hover);
}

.xw-list-state {
  padding: 24px 12px;
  text-align: center;
}

.xw-list-state-title {
  color: var(--xw-text-muted);
  font-size: 12px;
  font-weight: 600;
}

.xw-list-state-desc {
  color: var(--xw-text-faint);
  font-size: 11px;
  line-height: 1.6;
}

.xw-list-state-action {
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--xw-border-strong);
  border-radius: 8px;
  background: transparent;
  color: var(--xw-text);
  font-size: 11px;
}

.xw-messages-state {
  align-self: center;
  color: var(--xw-text-faint);
  font-size: 12px;
}

.xw-message.is-sending .xw-bubble {
  opacity: 0.62;
}

.xw-message.is-failed .xw-bubble {
  border-color: var(--xw-danger);
}

.xw-message-status-row {
  gap: 6px;
}

.xw-message-status {
  color: var(--xw-text-faint);
  font-size: 10px;
}

.xw-message.is-failed .xw-message-status {
  color: var(--xw-danger);
}

.xw-message-retry {
  height: 20px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--xw-text-muted);
  font-size: 10px;
  text-decoration: underline;
}

.xw-composer.is-disabled .xw-composer-box {
  opacity: 0.72;
}

.xw-composer-input:disabled {
  cursor: not-allowed;
}

.xw-composer-input:disabled::placeholder {
  color: var(--xw-text-muted);
}

/* 账号弹窗 */

.xw-account-overlay {
  position: absolute;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  inset: 0;
  padding: 24px;
  background: var(--xw-overlay);
  backdrop-filter: blur(4px);
}

.xw-account-overlay.is-hidden {
  display: none;
}

.xw-account-dialog {
  width: min(400px, 100%);
  max-height: min(640px, 100%);
  padding: 20px;
  overflow-y: auto;
  border: 1px solid var(--xw-border-strong);
  border-radius: 20px;
  background: var(--xw-elevated);
  box-shadow: var(--xw-shadow);
  scrollbar-color: var(--xw-scrollbar) transparent;
  scrollbar-width: thin;
}

.xw-account-head {
  justify-content: space-between;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--xw-border);
}

.xw-account-title {
  color: var(--xw-text);
  font-size: 15px;
  font-weight: 600;
}

.xw-account-profile {
  padding: 18px 0;
}

.xw-account-avatar {
  display: flex;
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--xw-border);
  border-radius: 999px;
  background: var(--xw-panel);
  color: var(--xw-text);
  font-size: 16px;
  font-weight: 600;
}

.xw-account-info {
  min-width: 0;
}

.xw-account-name {
  color: var(--xw-text);
  font-size: 14px;
  font-weight: 600;
}

.xw-account-desc {
  color: var(--xw-text-faint);
  font-size: 11.5px;
  line-height: 1.6;
}

.xw-account-actions {
  padding-top: 14px;
  border-top: 1px solid var(--xw-border);
}

.xw-auth-form {
  flex-direction: column;
  gap: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--xw-border);
}

.xw-auth-modes {
  padding-bottom: 2px;
}

.xw-auth-mode {
  height: 29px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--xw-text-faint);
  font-size: 11.5px;
}

.xw-auth-mode:hover {
  color: var(--xw-text);
}

.xw-auth-mode.is-active {
  border-color: var(--xw-border);
  background: var(--xw-active);
  color: var(--xw-text);
}

.xw-field {
  flex-direction: column;
  gap: 6px;
}

.xw-field-label {
  color: var(--xw-text-muted);
  font-size: 10.5px;
}

.xw-auth-input {
  display: block;
  width: 100%;
  height: 34px;
  box-sizing: border-box;
  padding: 0 10px;
  border: 1px solid var(--xw-border-strong);
  border-radius: 9px;
  outline: none;
  background: var(--xw-input);
  color: var(--xw-text);
  font-size: 12px;
}

.xw-auth-input::placeholder {
  color: var(--xw-text-faint);
}

.xw-auth-input:focus {
  border-color: var(--xw-border-strong);
  background: var(--xw-input);
  box-shadow: 0 0 0 2px var(--xw-active);
}

.xw-auth-input:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.xw-auth-error {
  color: var(--xw-danger);
  font-size: 11px;
  line-height: 1.5;
}

.xw-auth-error:empty {
  display: none;
}

.xw-auth-submit {
  width: 100%;
  height: 34px;
}

.xw-account-primary,
.xw-account-secondary {
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  font-size: 11.5px;
}

.xw-account-primary {
  border: 1px solid transparent;
  background: var(--xw-primary);
  color: var(--xw-primary-text);
  font-weight: 600;
}

.xw-account-secondary {
  border: 1px solid var(--xw-border-strong);
  background: transparent;
  color: var(--xw-text);
}

.xw-account-primary:disabled,
.xw-account-secondary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 群信息大弹窗 */

.xw-group-overlay {
  position: absolute;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  inset: 0;
  padding: 32px;
  background: var(--xw-overlay);
  backdrop-filter: blur(4px);
}

.xw-group-overlay.is-hidden {
  display: none;
}

.xw-group-dialog {
  width: min(920px, calc(100vw - 64px));
  height: 80vh;
  max-height: calc(100vh - 64px);
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--xw-border-strong);
  border-radius: 20px;
  background: var(--xw-elevated);
  box-shadow: var(--xw-shadow);
}

.xw-group-head {
  flex: 0 0 auto;
  padding: 16px 20px;
  border-bottom: 1px solid var(--xw-border);
}

.xw-group-heading {
  min-width: 0;
  margin-right: auto;
}

.xw-group-title {
  margin-right: 0;
  color: var(--xw-text);
  font-size: 15px;
  font-weight: 600;
}

.xw-group-subtitle {
  color: var(--xw-text-faint);
  font-size: 10.5px;
}

.xw-group-layout {
  flex: 1 1 auto;
  min-height: 0;
  align-items: stretch;
}

.xw-group-nav {
  width: 168px;
  flex: 0 0 168px;
  gap: 4px;
  padding: 12px;
  overflow-y: auto;
  border-right: 1px solid var(--xw-border);
  background: var(--xw-panel);
}

.xw-group-tab {
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--xw-text-muted);
  font-size: 12px;
  text-align: left;
}

.xw-group-tab:hover {
  background: var(--xw-hover);
}

.xw-group-tab.is-active {
  border-color: var(--xw-border);
  background: var(--xw-active);
  color: var(--xw-text);
}

.xw-group-body {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  padding: 20px;
  overflow: auto;
  scrollbar-color: var(--xw-scrollbar) transparent;
  scrollbar-width: thin;
}

.xw-group-profile {
  padding: 14px;
  border: 1px solid var(--xw-border);
  border-radius: 14px;
  background: var(--xw-panel);
}

.xw-group-section-title {
  margin-top: 2px;
  color: var(--xw-text-muted);
  font-size: 11px;
  font-weight: 600;
}

.xw-group-profile-info {
  min-width: 0;
}

.xw-group-name {
  color: var(--xw-text);
  font-size: 14px;
  font-weight: 600;
}

.xw-group-meta {
  color: var(--xw-text-faint);
  font-size: 11px;
}

.xw-group-info-rows {
  gap: 0;
}

.xw-group-row {
  justify-content: space-between;
  padding: 11px 0;
  border-top: 1px solid var(--xw-border);
}

.xw-group-row-label {
  color: var(--xw-text-muted);
  font-size: 11.5px;
}

.xw-group-row-value {
  color: var(--xw-text);
  font-size: 11.5px;
}

.xw-role-table {
  min-width: 560px;
}

.xw-role-row {
  align-items: flex-start;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--xw-border);
}

.xw-role-head {
  padding-top: 0;
  border-top: 0;
  color: var(--xw-text-faint);
  font-size: 11px;
}

.xw-role-head .xw-role-cell {
  color: var(--xw-text-faint);
  font-weight: 400;
}

.xw-role-cell {
  min-width: 0;
  font-size: 12px;
  line-height: 1.6;
}

.xw-role-name {
  flex: 0 0 140px;
  color: var(--xw-text);
  font-weight: 600;
}

.xw-role-rank {
  flex: 0 0 72px;
  color: var(--xw-text-muted);
  font-variant-numeric: tabular-nums;
}

.xw-role-perms {
  flex: 1 1 auto;
  color: var(--xw-text-muted);
}

.xw-group-note {
  display: block;
  padding-top: 12px;
  border-top: 1px solid var(--xw-border);
  color: var(--xw-text-faint);
  font-size: 10.5px;
  line-height: 1.6;
}

.xw-group-empty {
  margin: auto;
  padding: 48px 8px;
  text-align: center;
}

.xw-group-empty-title {
  color: var(--xw-text-muted);
  font-size: 12px;
  font-weight: 600;
}

.xw-group-empty-desc {
  margin-top: 6px;
  color: var(--xw-text-faint);
  font-size: 11px;
  line-height: 1.6;
}

/* 窄屏：会话列表变成主内容区内的抽屉 */

@media (max-width: 860px) {
  .xw-app.is-sidebar-open .xw-drawer-backdrop {
    display: block;
  }

  .xw-sidebar {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 20;
    width: min(300px, 84%);
    flex-basis: auto;
    border-right-color: var(--xw-border-strong);
    box-shadow: var(--xw-shadow);
    transform: translateX(-104%);
    transition: transform 0.22s ease;
  }

  .xw-app.is-sidebar-open .xw-sidebar {
    transform: translateX(0);
  }

  .xw-chat-header {
    padding: 0 16px;
  }

  .xw-messages {
    padding: 18px 16px 10px;
  }

  .xw-composer {
    padding: 12px 12px 12px;
  }

  .xw-settings-overlay {
    padding: 16px;
  }

  .xw-account-overlay {
    padding: 16px;
  }

  .xw-group-overlay {
    padding: 0;
  }

  .xw-group-dialog {
    width: 100%;
    height: 100%;
    max-height: none;
    border: 0;
    border-radius: 0;
  }

  .xw-group-layout {
    flex-direction: column !important;
  }

  .xw-group-nav {
    width: 100%;
    flex: 0 0 auto;
    flex-direction: row !important;
    gap: 4px;
    padding: 8px 12px;
    overflow-x: auto;
    overflow-y: hidden;
    border-right: 0;
    border-bottom: 1px solid var(--xw-border);
  }

  .xw-group-tab {
    width: auto;
    flex: 0 0 auto;
    height: 32px;
    white-space: nowrap;
  }

  .xw-group-body {
    padding: 16px;
  }
}

@media (max-width: 560px) {
  .xw-rail {
    width: 52px;
    flex-basis: 52px;
  }

  .xw-chat-members {
    display: none;
  }

  .xw-message {
    max-width: 92%;
  }

  .xw-empty {
    padding: 0 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
`;

/** 把主题样式注入文档；重复调用是幂等的。 */
export function installStyles(doc: Document = document): void {
  if (doc.querySelector('style[data-xwechat-styles]') !== null) {
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute('data-xwechat-styles', '');
  style.textContent = APP_STYLES;
  doc.head.appendChild(style);
}
