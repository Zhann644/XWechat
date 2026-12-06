export type FunctionKeys<T> = {
  [K in keyof T]-?: NonNullable<T[K]> extends (...args: never[]) => unknown
    ? K
    : never;
}[keyof T];

export type FunctionOf<T, K extends keyof T> = Extract<
  NonNullable<T[K]>,
  (...args: never[]) => unknown
>;

/** 方法名联合类型；Store 路由里的 fn 用它，不从 StoreCallRequest 反推。 */
export type MethodName<T> = FunctionKeys<T>;

export type MethodUnion<T> = {
  [K in FunctionKeys<T>]: {
    name: K;
    args: Parameters<FunctionOf<T, K>>;
  };
}[FunctionKeys<T>];
