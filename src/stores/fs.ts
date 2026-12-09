import {
  Bytes,
  Credential,
  Path,
  ReadDirOptions,
  ReadOptions,
  Registry,
  Kernel,
  readdirPage,
  Store,
  StoreFd,
  StoreHandle,
  StoreOptions,
  StorePath,
  StoreResult,
  StoreStat,
  WatchOptions,
  WriteOptions,
} from '@kernel';

/**
 * 前缀路由 store：自己不留数据，只把调用分发给 registry 里挂得更深的 store。
 *
 * - 挂在根上时它就是 master，是 kernel.invoke 的入口；
 * - 只做最长前缀匹配与路径切分，权限与业务语义全部在具体 store 里；
 * - fd 不带任何本地状态：句柄里留着 StorePath.absolute，回来时按它重新路由；
 * - 挂载点本身由它合成为目录（根、以及更深挂载点的祖先），所以 `ls /` 能看到
 *   下面挂了什么，`stat /` 也有结果。
 */

/** 一次路由的结果：命中的挂载前缀 + 那个 store。 */
type Route = {
  readonly prefix: Path;
  readonly store: Store;
};

export class FsStore implements Store {
  readonly registry: Registry;
  readonly kernel: Kernel;

  constructor(registry: Registry, kernel: Kernel) {
    this.registry = registry;
    this.kernel = kernel;
  }

  // ----- 路由

  /** 最长前缀匹配；自己不算候选，否则会无限自调用。 */
  private resolve(path: Path): Route | undefined {
    let best: Route | undefined;

    for (const [key, store] of this.registry.list()) {
      if (store === this) continue;

      const prefix = Path.from(key) as Path;
      if (!path.startsWith(prefix)) continue;
      if (best === undefined || prefix.length > best.prefix.length)
        best = { prefix, store };
    }

    return best;
  }

  /**
   * 挂在这个位置下面的子项，用来把挂载点拼成目录项。
   * 只看「下一段」而不是只看直接子目录：`/a/b` 挂上 store 时，`/` 也要能看到 `a`。
   */
  private mountChildren(path: Path): string[] {
    const names: string[] = [];

    for (const [key] of this.registry.list()) {
      const prefix = Path.from(key) as Path;
      if (prefix.isRoot || prefix.length <= path.length) continue;
      if (!prefix.startsWith(path)) continue;

      const name = prefix.at(path.length) as string;
      if (!names.includes(name)) names.push(name);
    }

    return names.sort();
  }

  /** 这个路径本身是合成目录吗：根，或者某个挂载点还没到（的祖先）。 */
  private isMountDir(path: Path): boolean {
    return path.isRoot || this.mountChildren(path).length > 0;
  }

  /** 切成目标 store 看到的路径：relative 相对它自己的挂载点。 */
  private storePath(absolute: Path, prefix: Path): StorePath {
    return StorePath.of(absolute, absolute.rest(prefix.length));
  }

  private statOfDir(): StoreStat {
    return { type: 'd', size: 0 };
  }

  // ----- 文件

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const route = this.resolve(path.absolute);

    // 没有 store 落在这一层：合成目录只用来过渡，能列不能写。
    if (route === undefined) {
      if (!this.isMountDir(path.absolute))
        return StoreResult.error('not found');
      if (options.write) return StoreResult.error('is a directory');

      const handle = await StoreHandle.create(
        this.registry,
        'd',
        path,
        options,
        cred,
      );
      return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
    }

    return route.store.open(
      cred,
      this.storePath(path.absolute, route.prefix),
      options,
    );
  }

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = this.registry.getHandle(fd);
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
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');

    const route = this.resolve(handle.path.absolute);
    if (route === undefined) return StoreResult.error('is a directory');

    return route.store.write(fd, data, options);
  }

  async readdir(
    fd: StoreFd,
    options: ReadDirOptions,
  ): Promise<StoreResult<string[]>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');

    const absolute = handle.path.absolute;
    const mounted = this.mountChildren(absolute);
    const route = this.resolve(absolute);

    if (route === undefined) {
      if (!this.isMountDir(absolute))
        return StoreResult.error('not a directory');
      return StoreResult.ok(readdirPage(mounted, options));
    }

    // 真实目录的内容 + 挂在它下面的子 store，合成一份列表。
    const listed = await route.store.readdir(fd, options);
    if (!listed.ok) return listed;

    const names = [...listed.value];
    for (const name of mounted) if (!names.includes(name)) names.push(name);
    return StoreResult.ok(readdirPage(names, options));
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');

    const route = this.resolve(handle.path.absolute);
    if (route === undefined) return this.registry.unregisterHandle(fd);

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

  // ----- 目录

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
    // 挂载点是内核命令挂的，这里不能凭空建。
    const route = this.resolve(path.absolute);
    if (route === undefined) return StoreResult.error('not found');

    return route.store.mkdir(cred, this.storePath(path.absolute, route.prefix));
  }

  async rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const route = this.resolve(path.absolute);
    if (route === undefined) return StoreResult.error('not found');

    return route.store.rmdir(cred, this.storePath(path.absolute, route.prefix));
  }
}
