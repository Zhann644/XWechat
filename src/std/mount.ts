import {
  Bytes,
  Kernel,
  ReadDirOptions,
  ReadOptions,
  Store,
  StoreFd,
  StoreOptions,
  StorePath,
  StoreResult,
  StoreStat,
  WatchOptions,
  WriteOptions,
} from '@kernel';
import { readdirPage } from '@utils/pagination';
import { Credential } from '@utils/cred';
import { Path } from '@utils/path';
import { FdTable, StoreHandle } from './fd';

type Route = {
  readonly prefix: Path;
  readonly store: Store;
};

type Mount = {
  readonly prefix: Path;
  readonly store: Store;
};

/**
 * 根挂载表。host 创建它并交给 Kernel 作为 root Store。
 * 不是 Kernel 的一部分，也不注入 Store 构造器。
 */
export class MountStore implements Store {
  private readonly fd: FdTable;
  private readonly mounts = new Map<string, Mount>();
  private kernel: Kernel | undefined;

  constructor(fd: FdTable) {
    this.fd = fd;
  }

  attachKernel(kernel: Kernel): void {
    this.kernel = kernel;
    for (const mount of this.mounts.values())
      kernel.bindWatchPath(mount.store, mount.prefix);
  }

  mount(prefix: Path, store: Store): StoreResult<void> {
    const key = prefix.key();
    if (this.mounts.has(key)) return StoreResult.error('already exists');
    this.mounts.set(key, { prefix, store });
    this.kernel?.bindWatchPath(store, prefix);
    return StoreResult.ok();
  }

  unmount(prefix: Path): StoreResult<number> {
    const mount = this.mounts.get(prefix.key());
    if (mount === undefined) return StoreResult.error('not found');
    this.mounts.delete(prefix.key());
    const dropped = this.fd.drop(prefix);
    if (this.kernel !== undefined) void this.kernel.closeWatches(mount.store);
    return StoreResult.ok(dropped);
  }

  list(): readonly Mount[] {
    return [...this.mounts.values()];
  }

  get(prefix: Path): Store | undefined {
    return this.mounts.get(prefix.key())?.store;
  }

  private resolve(path: Path): Route | undefined {
    let best: Route | undefined;
    for (const mount of this.mounts.values()) {
      if (!path.startsWith(mount.prefix)) continue;
      if (best === undefined || mount.prefix.length > best.prefix.length)
        best = mount;
    }
    return best;
  }

  private mountChildren(path: Path): string[] {
    const names: string[] = [];
    for (const mount of this.mounts.values()) {
      const prefix = mount.prefix;
      if (prefix.isRoot || prefix.length <= path.length) continue;
      if (!prefix.startsWith(path)) continue;
      const name = prefix.at(path.length) as string;
      if (!names.includes(name)) names.push(name);
    }
    return names.sort();
  }

  private isMountDir(path: Path): boolean {
    return path.isRoot || this.mountChildren(path).length > 0;
  }

  private storePath(absolute: Path, prefix: Path): StorePath {
    return StorePath.of(absolute, absolute.rest(prefix.length));
  }

  private statOfDir(): StoreStat {
    return { type: 'd', size: 0 };
  }

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const route = this.resolve(path.absolute);
    if (route === undefined) {
      if (!this.isMountDir(path.absolute))
        return StoreResult.error('not found');
      if (options.write) return StoreResult.error('is a directory');
      const handle = StoreHandle.create(this.fd, 'd', path, options, cred);
      return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
    }
    return route.store.open(
      cred,
      this.storePath(path.absolute, route.prefix),
      options,
    );
  }

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = this.fd.get(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    const route = this.resolve(handle.path.absolute);
    if (route === undefined) return StoreResult.error('is a directory');
    return route.store.read(fd, options);
  }

  async write(
    fd: StoreFd,
    data: Bytes,
    options: WriteOptions,
  ): Promise<StoreResult<void>> {
    const handle = this.fd.get(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    const route = this.resolve(handle.path.absolute);
    if (route === undefined) return StoreResult.error('is a directory');
    return route.store.write(fd, data, options);
  }

  async readdir(
    fd: StoreFd,
    options: ReadDirOptions,
  ): Promise<StoreResult<string[]>> {
    const handle = this.fd.get(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    const absolute = handle.path.absolute;
    const mounted = this.mountChildren(absolute);
    const route = this.resolve(absolute);
    if (route === undefined) {
      if (!this.isMountDir(absolute))
        return StoreResult.error('not a directory');
      return StoreResult.ok(readdirPage(mounted, options));
    }
    const listed = await route.store.readdir(fd, options);
    if (!listed.ok) return listed;
    const names = [...listed.value];
    for (const name of mounted) if (!names.includes(name)) names.push(name);
    return StoreResult.ok(readdirPage(names, options));
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    const handle = this.fd.get(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    const route = this.resolve(handle.path.absolute);
    if (route === undefined) return this.fd.remove(fd);
    return route.store.close(fd);
  }

  async watch(
    cred: Credential,
    path: StorePath,
    options: WatchOptions,
  ): Promise<StoreResult<StoreFd>> {
    const route = this.resolve(path.absolute);
    if (route === undefined) return StoreResult.error('not found');
    return route.store.watch(
      cred,
      this.storePath(path.absolute, route.prefix),
      options,
    );
  }

  async rename(
    cred: Credential,
    from: StorePath,
    to: StorePath,
  ): Promise<StoreResult<void>> {
    const source = this.resolve(from.absolute);
    const target = this.resolve(to.absolute);
    if (source === undefined || target === undefined)
      return StoreResult.error('not found');
    if (source.prefix.key() !== target.prefix.key())
      return StoreResult.error('invalid argument');
    return source.store.rename(
      cred,
      this.storePath(from.absolute, source.prefix),
      this.storePath(to.absolute, target.prefix),
    );
  }

  async unlink(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const route = this.resolve(path.absolute);
    if (route === undefined) return StoreResult.error('not found');
    return route.store.unlink(
      cred,
      this.storePath(path.absolute, route.prefix),
    );
  }

  async getattr(
    cred: Credential,
    path: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    const route = this.resolve(path.absolute);
    if (route === undefined) {
      if (!this.isMountDir(path.absolute))
        return StoreResult.error('not found');
      return StoreResult.ok(this.statOfDir());
    }
    return route.store.getattr(
      cred,
      this.storePath(path.absolute, route.prefix),
    );
  }

  async mkdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const route = this.resolve(path.absolute);
    if (route === undefined) return StoreResult.error('not found');
    return route.store.mkdir(
      cred,
      this.storePath(path.absolute, route.prefix),
    );
  }

  async rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const route = this.resolve(path.absolute);
    if (route === undefined) return StoreResult.error('not found');
    return route.store.rmdir(
      cred,
      this.storePath(path.absolute, route.prefix),
    );
  }
}
