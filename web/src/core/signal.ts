type Listener<T> = (value: T) => void;

let collector: Set<AnySignal> | null = null;

export type AnySignal = Signal<unknown>;

/** 最小响应式值容器；只在 Object.is 变化时通知。 */
export class Signal<T> {
  #value: T;
  readonly #listeners = new Set<Listener<T>>();

  constructor(value: T) {
    this.#value = value;
  }

  get value(): T {
    collector?.add(this as AnySignal);
    return this.#value;
  }

  set value(next: T) {
    if (Object.is(this.#value, next)) {
      return;
    }
    this.#value = next;
    for (const listener of [...this.#listeners]) {
      listener(next);
    }
  }

  update(updater: (value: T) => T): void {
    this.value = updater(this.#value);
  }

  subscribe(listener: Listener<T>): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
}

/** 收集一次计算函数读取到的 Signal。 */
export function collect<T>(compute: () => T): {
  readonly value: T;
  readonly dependencies: ReadonlySet<AnySignal>;
} {
  const previous = collector;
  const dependencies = new Set<AnySignal>();
  collector = dependencies;
  try {
    return { value: compute(), dependencies };
  } finally {
    collector = previous;
  }
}
