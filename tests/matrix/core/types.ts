import type { StoreOptions } from '@kernel';

export type MatrixStore = 'account' | 'group';

export type MatrixAction =
  | 'open'
  | 'read'
  | 'write'
  | 'readdir'
  | 'getattr'
  | 'unlink'
  | 'rmdir'
  | 'rename'
  | 'mkdir'
  | 'close'
  | 'watch';

export type FdMode = 'valid' | 'closed' | 'invalid';

export type MatrixCase = {
  readonly id: string;
  readonly store: MatrixStore;
  readonly node: string;
  readonly path: string;
  readonly actor: string;
  readonly action: MatrixAction;
  readonly options?: StoreOptions;
  readonly fdMode?: FdMode;
  readonly fdActor?: string;
  readonly bytes?: string;
  readonly to?: string;
};

export type MatrixResult =
  { readonly ok: true } | { readonly ok: false; readonly error: string };

export type MatrixReport = {
  readonly store: MatrixStore;
  readonly results: Readonly<Record<string, MatrixResult>>;
};

export type MatrixNode = {
  readonly id: string;
  readonly path: string;
  readonly kind: 'dir' | 'file' | 'missing';
};
