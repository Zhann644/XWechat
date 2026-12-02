export type FunctionKeys<T> = {
  [K in keyof T]-?: NonNullable<T[K]> extends (...args: never[]) => unknown
    ? K
    : never;
}[keyof T];

export type FunctionOf<T, K extends keyof T> = Extract<
  NonNullable<T[K]>,
  (...args: never[]) => unknown
>;

export type MethodUnion<T> = {
  [K in FunctionKeys<T>]: {
    name: K;
    args: Parameters<FunctionOf<T, K>>;
  };
}[FunctionKeys<T>];
