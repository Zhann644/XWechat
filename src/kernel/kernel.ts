import { IOEmitter } from '@utils/io-emitter';
import { Registry } from './registry';
import { StoreCallRequest, StoreCallResult, StoreResult } from './store-utils';

/**
 * 内核：一个 registry + 一条串行队列，是 store 调用的唯一入口。
 *
 * - commit：结构变更（挂载/卸载/热重载）按登记顺序串行执行；
 * - invoke：外部 store 调用，不排队，直接落到 master store。
 *
 * 进程边界在 server.ts / client.ts，这里不区分调用来自本地还是另一个进程。
 */
export class Kernel {
  readonly registry: Registry;
  readonly logger = new IOEmitter();

  private tail: Promise<unknown> = Promise.resolve();

  constructor(registry: Registry) {
    this.registry = registry;
  }

  /** 结构变更串行执行；前面的 commit 失败不会卡住后面的。 */
  commit<T>(fn: () => T | Promise<T>): Promise<T> {
    const run = this.tail.then(() => fn());
    this.tail = this.settle(run);
    return run;
  }

  private async settle(run: Promise<unknown>): Promise<void> {
    try {
      await run;
    } catch {
      /* 失败不阻塞后续 commit */
    }
  }

  // ----- 向内

  /**
   * 接受外部调用：按方法名索引 store，结果原样回帧。
   *
   * 不排队。结构变更与在途调用之间没有隔离——卸载时被 drop 的句柄会让
   * 那次调用后续的 read/write 返回 'fd not exists'，调用方要能接受。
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
