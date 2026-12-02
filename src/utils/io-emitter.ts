import { EventEmitter } from 'node:events';

export type IOEvents = {
  log: [kind: 'info' | 'fatal' | 'warn', message: string];
  result: [kind: 'info' | 'fatal' | 'warn', value: string];
  resultBegin: [date: number];
  resultEnd: [date: number];
};

export type IOEmitter = EventEmitter<IOEvents>;
export const IOEmitter = EventEmitter<IOEvents>;
