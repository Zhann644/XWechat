import {
  Bytes,
  Credential,
  Kernel,
  ReadDirOptions,
  ReadOptions,
  Registry,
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
 * 只记录调用、按 relative 回显的最小 store。
 * 用来观察 FsStore 把一次调用路由到了哪个挂载点，不承载真实数据。
 */
export class RecordingStore implements Store {
  readonly registry: Registry;
  readonly kernel: Kernel;
  readonly label: string;
  /** 每次调用记成 `方法名:相对路径`。 */
  readonly calls: string[] = [];

  constructor(registry: Registry, kernel: Kernel, label: string) {
    this.registry = registry;
    this.kernel = kernel;
    this.label = label;
  }

  private record(method: string, path: StorePath): void {
    this.calls.push(`${method}:${path.relative.toString()}`);
  }

  private target(fd: StoreFd): StoreHandle | undefined {
    return this.registry.getHandle(fd);
  }

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    this.record('open', path);
    const handle = await StoreHandle.create(
      this.registry,
      'f',
      path,
      options,
      cred,
    );
    return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
  }

  async read(fd: StoreFd, _options: ReadOptions): Promise<StoreResult<Bytes>> {
    const handle = this.target(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    this.record('read', handle.path);
    return StoreResult.ok(Bytes.from(this.label));
  }

  async write(
    fd: StoreFd,
    _data: Bytes,
    _options: WriteOptions,
  ): Promise<StoreResult<void>> {
    const handle = this.target(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    this.record('write', handle.path);
    return StoreResult.ok();
  }

  async readdir(
    fd: StoreFd,
    _options: ReadDirOptions,
  ): Promise<StoreResult<string[]>> {
    const handle = this.target(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    this.record('readdir', handle.path);
    return StoreResult.ok(['leaf']);
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    return this.registry.unregisterHandle(fd);
  }

  async watch(
    _cred: Credential,
    _path: StorePath,
    _options: WatchOptions,
  ): Promise<StoreResult<StoreFd>> {
    return StoreResult.error('invalid argument');
  }

  async rename(
    _cred: Credential,
    _from: StorePath,
    _to: StorePath,
  ): Promise<StoreResult<void>> {
    return StoreResult.ok();
  }

  async unlink(
    _cred: Credential,
    _path: StorePath,
  ): Promise<StoreResult<void>> {
    return StoreResult.ok();
  }

  async getattr(
    _cred: Credential,
    path: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    this.record('getattr', path);
    return StoreResult.ok({ type: 'f', size: 1 });
  }

  async mkdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.ok();
  }

  async rmdir(_cred: Credential, _path: StorePath): Promise<StoreResult<void>> {
    return StoreResult.ok();
  }
}
