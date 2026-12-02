import { IOEmitter } from '@utils/io-emitter';
import { Registry } from './registry';
import { StoreCallRequest, StoreCallResult, StoreResult } from './store-utils';

/**
 * 内核：一个 registry + 一份并发排序，是 store 调用的唯一入口。
 *
 * - commit：结构变更（挂载/卸载/热重载）先等在途 request 收尾再执行，彼此串行；
 * - request：普通请求，排在已登记的 commit 之后，并计入 activeRequests；
 * - invoke：外部发来的 store 调用，按方法名落到 master store。
 *
 * 进程边界在 server.ts / client.ts，这里不区分调用来自本地还是另一个进程。
 */
export class Kernel {
  readonly registry: Registry;
  readonly logger = new IOEmitter();

  private activeRequests = new Set<Promise<unknown>>();
  private tail: Promise<unknown> = Promise.resolve();

  constructor(registry: Registry) {
    this.registry = registry;
  }

  // ----- 并发：commit 与之前发出的 request 互斥，之后的 request 排在 commit 后面

  /** 原子提交：先等在途的 request 收尾，再执行 fn；多个 commit 也按序串行。 */
  commit<T>(fn: () => T | Promise<T>): Promise<T> {
    const inflight = [...this.activeRequests];
    const run = this.tail.then(async () => {
      await Promise.allSettled(inflight);
      return fn();
    });
    this.tail = Promise.allSettled([run]).then(() => undefined);
    return run;
  }

  /** 普通请求：排在已登记的 commit 之后执行，并计入 activeRequests。 */
  request<T>(fn: () => T | Promise<T>): Promise<T> {
    const result = this.tail.then(() => fn());
    this.activeRequests.add(result);
    return result.finally(() => {
      this.activeRequests.delete(result);
    });
  }

  // ----- 向内

  /**
   * 接受外部调用：按方法名索引 store，结果原样回帧。
   *
   * 直接调用，不进 request：store 调用不再占用 commit 的互斥窗口，
   * 非 IO 的部分可以和 IO 完全并行。request/commit 留给需要显式排序的场合
   * （挂载/卸载、批量迁移）。
   *
   * 代价：commit 不再等待在途的 store 调用，所以结构变更与正在跑的调用之间
   * 没有隔离——卸载时被 drop 的句柄会让那次调用后续的 read/write 返回
   * 'fd not exists'，调用方要能接受这种结果。
   */
  async invoke(call: StoreCallRequest): Promise<StoreCallResult> {
    const master = this.registry.getMaster();
    if (master === undefined)
      return StoreCallResult.error('master store not exists');

    // 必须带接收者调用：store 都是类实例，方法里要用 this.registry / this.xxx。
    const method: unknown = master[call.name];
    if (typeof method !== 'function')
      return StoreCallResult.error('store method not exists');

    const fn = method as (...args: unknown[]) => Promise<StoreResult<unknown>>;
    try {
      // 接收者和参数都要给：store 方法里要用 this.registry / this.xxx。
      const result = await fn.apply(master, [...call.args]);
      // 外层只表示“传输成功”，业务结果原样放进 value。
      return StoreCallResult.ok(result);
    } catch (error) {
      // 静默吞掉的话，调用方只看到 EIO，查不出是哪一步炸的。
      this.logger.emit(
        'log',
        'warn',
        `store ${call.name} failed: ${String(error)}`,
      );
      return StoreCallResult.error('call failed');
    }
  }
}
