import { IOEmitter } from '@utils/io-emitter';
import { Path } from '@utils/path';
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

/** Kernel 只管调用和 watch，不持有 fd/mount/route/registry。 */
export class Kernel {
  readonly logger = new IOEmitter();

  private tail: Promise<unknown> = Promise.resolve();
  private readonly watches = new Map<StoreFd, WatchRecord>();
  private readonly watchPaths = new Map<Store, Path>();

  constructor(private readonly root: Store) {}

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

  async invoke(call: StoreCallRequest): Promise<StoreCallResult> {
    const method: unknown = this.root[call.name];
    if (typeof method !== 'function')
      return StoreCallResult.error('store method not exists');

    const fn = method as (...args: unknown[]) => Promise<StoreResult<unknown>>;
    try {
      const result = await fn.apply(this.root, [...call.args]);
      return StoreCallResult.ok(result);
    } catch (error) {
      this.logger.emit(
        'log',
        'warn',
        `store ${call.name} failed: ${String(error)}`,
      );
      return StoreCallResult.error('call failed');
    }
  }

  async watch(
    request: WatchRequest,
    sink: KernelWatchSink,
  ): Promise<StoreCallResult> {
    const result = await this.invoke(request);
    if (!result.ok || !result.value.ok) return result;

    const fd = result.value.value;
    if (typeof fd !== 'string') return StoreCallResult.error('call failed');
    if (this.watches.has(fd)) return StoreCallResult.error('call failed');

    this.watches.set(fd, {
      fd,
      path: request.args[1].absolute,
      recursive: request.args[2].recursive ?? false,
      sink,
      seq: 0,
    });
    return result;
  }

  closeWatch(fd: StoreFd): Promise<StoreCallResult> {
    this.watches.delete(fd);
    return this.invoke({ name: 'close', args: [fd] });
  }

  bindWatchPath(store: Store, prefix: Path): void {
    this.watchPaths.set(store, prefix);
  }

  async closeWatches(store: Store): Promise<void> {
    const prefix = this.watchPaths.get(store);
    this.watchPaths.delete(store);
    if (prefix === undefined) return;
    for (const watch of [...this.watches.values()]) {
      if (!watch.path.startsWith(prefix)) continue;
      await this.closeWatch(watch.fd);
    }
  }

  publish(store: Store, event: StoreEvent): void {
    const prefix = this.watchPaths.get(store);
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

  private matches(watch: WatchRecord, path: Path): boolean {
    if (path.equals(watch.path)) return true;
    if (!path.startsWith(watch.path)) return false;
    if (watch.recursive) return true;
    return path.rest(watch.path.length).length === 1;
  }
}
