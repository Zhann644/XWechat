import type {
  StoreOptions,
  StorePath,
  StoreResult,
  StoreType,
} from '@kernel/store-utils';
import { StoreFd, StoreResult as result } from '@kernel/store-utils';
import type { Credential } from '@utils/cred';
import { Path } from '@utils/path';

/** 不透明句柄；表由 std 管理，Store 只生成/使用 fd。 */
export class StoreHandle {
  readonly fd: StoreFd;
  readonly type: StoreType;
  readonly path: StorePath;
  readonly options: StoreOptions;
  readonly credential: Credential;

  private constructor(
    fd: StoreFd,
    type: StoreType,
    path: StorePath,
    options: StoreOptions,
    credential: Credential,
  ) {
    this.fd = fd;
    this.type = type;
    this.path = path;
    this.options = options;
    this.credential = credential;
  }

  static create(
    table: FdTable,
    type: StoreType,
    path: StorePath,
    options: StoreOptions,
    credential: Credential,
  ): StoreResult<StoreHandle> {
    const handle = new StoreHandle(
      StoreFd.generate(),
      type,
      path,
      options,
      credential,
    );
    const registered = table.register(handle);
    return registered.ok ? result.ok(handle) : registered;
  }

  can(options: StoreOptions): boolean {
    if (options.read && !this.options.read) return false;
    if (options.write && !this.options.write) return false;
    return true;
  }
}

/** fd 管理器；完全不依赖 Kernel。 */
export class FdTable {
  private readonly handles = new Map<StoreFd, StoreHandle>();

  register(handle: StoreHandle): StoreResult<void> {
    if (this.handles.has(handle.fd)) return result.error('fd already exists');
    this.handles.set(handle.fd, handle);
    return result.ok();
  }

  get(fd: StoreFd): StoreHandle | undefined {
    return this.handles.get(fd);
  }

  remove(fd: StoreFd): StoreResult<void> {
    if (!this.handles.has(fd)) return result.error('fd not exists');
    this.handles.delete(fd);
    return result.ok();
  }

  drop(prefix: Path): number {
    let dropped = 0;
    for (const [fd, handle] of this.handles) {
      if (!prefix.isRoot && !handle.path.absolute.startsWith(prefix)) continue;
      this.handles.delete(fd);
      dropped += 1;
    }
    return dropped;
  }
}
