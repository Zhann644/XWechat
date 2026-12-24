import type { Component } from '@/core/index.js';
import { AppShell } from '@/app/components/app-shell.js';
import { ChatState } from '@/app/state.js';

export function App(state?: ChatState): Component {
  return AppShell(state ?? new ChatState());
}
