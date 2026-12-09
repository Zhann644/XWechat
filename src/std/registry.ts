import { Store } from '@kernel/store';
import { StoreFd, StoreResult } from '@kernel/store-utils';
import { StoreHandle } from './fd';
import { Path } from '@utils/path';

export class Registry {
  /** 按 Path.key() 索引：Path 是每段独立的实例，用对象本身当键永远查不到。 */
  private readonly stores = new Map<string, Store>();
  private readonly handles = new Map<StoreFd, StoreHandle>();

  register(prefix: Path, store: Store): void {
    this.stores.set(prefix.key(), store);
  }

  get(prefix: Path): Store | undefined {
    return this.stores.get(prefix.key());
  }

  list(): ReadonlyMap<string, Store> {
    return this.stores;
  }

  /** 挂在根上的 store：所有调用先落到它，挂载层落地后才会往上拆。 */
  getMaster(): Store | undefined {
    return this.get(Path.root);
  }

  unregister(prefix: Path): void {
    this.stores.delete(prefix.key());
  }

  /**
   * 卸载一个前缀时，把它名下（含根）的句柄一起作废。
   * 不作废的话：句柄表只增不减，而且重新挂上同名前缀后，旧 fd 会“复活”到新 store。
   */
  dropHandles(prefix: Path): number {
    let dropped = 0;
    for (const [fd, handle] of this.handles) {
      if (!prefix.isRoot && !handle.path.absolute.startsWith(prefix)) continue;
      this.handles.delete(fd);
      dropped += 1;
    }
    return dropped;
  }

  registerHandle(handle: StoreHandle): StoreResult<void> {
    if (this.handles.has(handle.fd))
      return StoreResult.error('fd already exists');
    this.handles.set(handle.fd, handle);
    return StoreResult.ok();
  }

  getHandle(fd: StoreFd): StoreHandle | undefined {
    return this.handles.get(fd);
  }

  unregisterHandle(fd: StoreFd): StoreResult<void> {
    if (!this.handles.has(fd)) return StoreResult.error('fd not exists');
    this.handles.delete(fd);
    return StoreResult.ok();
  }
}
