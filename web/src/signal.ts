/** Signal 订阅回调，收到变化后的值。 */
export type SignalListener<T> = (value: T) => void;

/** @internal 依赖收集用的任意 Signal 类型。 */
export type AnySignal = Signal<any>;

let activeTracker: Set<AnySignal> | null = null;

/**
 * 在依赖收集上下文中执行计算。
 * @internal 供响应式 Text 等绑定层使用，不属于日常业务 API。
 */
export function collect<T>(compute: () => T): {
  value: T;
  dependencies: ReadonlySet<AnySignal>;
} {
  const previous = activeTracker;
  const dependencies = new Set<AnySignal>();
  activeTracker = dependencies;
  try {
    return { value: compute(), dependencies };
  } finally {
    activeTracker = previous;
  }
}

/**
 * 最小响应式值容器。
 *
 * - 只有值实际变化（Object.is 比较）时才通知订阅者。
 * - subscribe() 返回幂等的取消订阅函数。
 */
export class Signal<T> {
  #value: T;
  #listeners = new Set<SignalListener<T>>();

  constructor(initial: T) {
    this.#value = initial;
  }

  get value(): T {
    activeTracker?.add(this);
    return this.#value;
  }

  set value(next: T) {
    if (Object.is(next, this.#value)) {
      return;
    }
    this.#value = next;

    const listeners = [...this.#listeners];
    for (const listener of listeners) {
      if (this.#listeners.has(listener)) {
        listener(next);
      }
    }
  }

  /** 基于当前值计算新值并写回；返回写回后的实际值。 */
  update(updater: (value: T) => T): T {
    const next = updater(this.#value);
    this.value = next;
    return this.#value;
  }

  /** 订阅变化，返回取消订阅函数；订阅时不会立即回调。 */
  subscribe(listener: SignalListener<T>): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
}
