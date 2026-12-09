import { IOEmitter } from '@utils/io-emitter';
import { Path } from '@utils/path';
import { Registry } from '@std/registry';
import type { Store } from './store';
import {
  KernelWatchSink,
  StoreCallRequest,
  StoreCallResult,
  StoreEvent,
  StoreFd,
  StoreResult,
  WatchEvent,
} from './store-utils';

type WatchRequest = Extract<StoreCallRequest, { readonly name: 'watch' }>;

type WatchRecord = {
  readonly fd: StoreFd;
  readonly path: Path;
  readonly recursive: boolean;
  readonly sink: KernelWatchSink;
  seq: number;
};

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
  private readonly watches = new Map<StoreFd, WatchRecord>();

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

  // ----- watch

  /**
   * 注册一个 watch。store.watch 仍走普通 invoke；成功后 Kernel 记住
   * fd → sink，后续由 Store 调 publish 推事件。
   */
  async watch(
    request: WatchRequest,
    sink: KernelWatchSink,
  ): Promise<StoreCallResult> {
    const result = await this.invoke(request);
    if (!result.ok || !result.value.ok) return result;

    const fd = result.value.value;
    if (typeof fd !== 'string') return StoreCallResult.error('call failed');
    if (this.watches.has(fd)) return StoreCallResult.error('call failed');

    const path = request.args[1].absolute;
    this.watches.set(fd, {
      fd,
      path,
      recursive: request.args[2].recursive ?? false,
      sink,
      seq: 0,
    });
    return result;
  }

  /** 先删订阅，再关 store fd；关闭失败也保持“已取消订阅”。 */
  closeWatch(fd: StoreFd): Promise<StoreCallResult> {
    this.watches.delete(fd);
    return this.invoke({ name: 'close', args: [fd] });
  }

  /**
   * Store 业务变更后发布相对事件；Kernel 负责补挂载前缀、匹配 watch、
   * 生成 seq，并调用对应连接的 sink。
   */
  publish(store: Store, event: StoreEvent): void {
    const prefix = this.prefixOf(store);
    const relative = Path.from(event.path);
    if (prefix === undefined || relative === undefined) return;

    const absolute = prefix.join(relative);
    if (absolute === undefined) return;
    const fromRelative =
      event.from === undefined ? undefined : Path.from(event.from);
    const from =
      fromRelative === undefined ? undefined : prefix.join(fromRelative);

    for (const watch of [...this.watches.values()]) {
      if (!this.matches(watch, absolute)) continue;
      watch.seq += 1;
      const payload: WatchEvent = {
        kind: event.kind,
        path: absolute.toString(),
        at: event.at,
        seq: watch.seq,
        ...(from === undefined ? {} : { from: from.toString() }),
      };
      try {
        watch.sink(watch.fd, payload);
      } catch (error) {
        this.watches.delete(watch.fd);
        this.logger.emit(
          'log',
          'warn',
          `watch sink failed: ${String(error)}`,
        );
      }
    }
  }

  private prefixOf(store: Store): Path | undefined {
    for (const [key, candidate] of this.registry.list()) {
      if (candidate !== store) continue;
      return Path.from(key);
    }
    return undefined;
  }

  private matches(watch: WatchRecord, path: Path): boolean {
    if (path.equals(watch.path)) return true;
    if (!path.startsWith(watch.path)) return false;
    if (watch.recursive) return true;
    return path.rest(watch.path.length).length === 1;
  }
}
