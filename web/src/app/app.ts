import { Button, Column, type Component } from '@/core/index.js';

export function App(): Component {
  return Column(Button('Click Me')).padding('0 700px 0 700px');
}
