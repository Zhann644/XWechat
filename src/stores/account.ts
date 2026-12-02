import {
  Bytes,
  Credential,
  Kernel,
  Path,
  ReadOptions,
  Registry,
  Segment,
  Store,
  StoreFd,
  StoreHandle,
  StoreOptions,
  StorePath,
  StoreResult,
  StoreStat,
  StoreType,
  WriteOptions,
} from '@kernel';

/** 一条账号：字段全都在，没写过的就是空串。 */
type Account = {
  board: string;
  nickname: string;
  email: string;
};

type Field = keyof Account;

/** 账号目录里有什么。 */
const ACCOUNT_NAMES: Segment[] = ['board', 'nickname', 'selfspace'];

/** selfspace 里只有邮箱。 */
const SELFSPACE_NAMES: Segment[] = ['email'];

/** 账号内路径认出来是什么：字段、目录，或者这里什么都没有。 */
function nodeAt(inner: Path): Field | 'dir' | undefined {
  if (inner.isRoot) return 'dir';
  switch (inner.key()) {
    case 'board':
      return 'board';
    case 'nickname':
      return 'nickname';
    case 'selfspace':
      return 'dir';
    case 'selfspace/email':
      return 'email';
  }
  return undefined;
}

/** 读：board、nickname 谁都能看，email 只有本人。 */
function canRead(cred: Credential, uid: Segment, field: Field): boolean {
  return field !== 'email' || cred.uid === uid;
}

/** 写：board 谁都能改，其余只有本人。 */
function canWrite(cred: Credential, uid: Segment, field: Field): boolean {
  return field === 'board' || cred.uid === uid;
}

/** 列目录：账号目录公开，selfspace 只有本人。 */
function canEnter(cred: Credential, uid: Segment, inner: Path): boolean {
  return inner.isRoot || cred.uid === uid;
}

/** 路径解析结果：根目录，或者某个账号 + 账号内的位置。 */
type Node =
  | { readonly kind: 'root' }
  | {
      readonly kind: 'account';
      readonly uid: Segment;
      readonly account: Account;
      readonly inner: Path;
    };

/**
 * 账户 store：`/account/<uid>/<字段>`。
 *
 * 权限就三处硬编码（canRead / canWrite / canEnter）加两条记录级规则：
 * - 任何人都能在根目录 mkdir（注册时还没有账号，归属由调用方定），别处不行；
 * - 只有本人能 rmdir 自己的账号（整条原子删除，不看字段空不空），别人不行；
 * - 字段能读写不等于能删，字段一律不能删。
 */
export class AccountStore implements Store {
  readonly registry: Registry;
  readonly kernel: Kernel;

  /** 账号名（uid）→ 账号。 */
  private readonly accounts = new Map<string, Account>();

  constructor(registry: Registry, kernel: Kernel) {
    this.registry = registry;
    this.kernel = kernel;
  }

  // ----- 路径

  /** 路径 → 节点；账号不存在、不是字段/目录的位置都是 not found。 */
  private resolve(path: StorePath): StoreResult<Node> {
    const relative = path.relative;
    if (relative.isRoot) return StoreResult.ok({ kind: 'root' });

    const uid = relative.at(0) as Segment;
    const account = this.accounts.get(uid);
    if (account === undefined) return StoreResult.error('not found');

    const inner = relative.rest(1);
    if (nodeAt(inner) === undefined) return StoreResult.error('not found');
    return StoreResult.ok({ kind: 'account', uid, account, inner });
  }

  /** 只有本人、而且路径正好是自己的账号目录：删账号、改账号名都靠它。 */
  private own(
    cred: Credential,
    path: StorePath,
  ): StoreResult<{ uid: Segment; account: Account }> {
    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    if (node.kind !== 'account' || !node.inner.isRoot || node.uid !== cred.uid)
      return StoreResult.error('permission denied');
    return StoreResult.ok({ uid: node.uid, account: node.account });
  }

  /** fd → 节点；身份在 open 时判过，这里只复核句柄和 open 申请的权限。 */
  private nodeOf(fd: StoreFd, options: StoreOptions): StoreResult<Node> {
    const handle = this.registry.getHandle(fd);
    if (handle === undefined) return StoreResult.error('fd not exists');
    if (!handle.can(options)) return StoreResult.error('permission denied');
    return this.resolve(handle.path);
  }

  /** fd → 字段，read/write 共用；根和目录都不是文件。 */
  private fileOf(
    fd: StoreFd,
    options: StoreOptions,
  ): StoreResult<{ account: Account; field: Field }> {
    const resolved = this.nodeOf(fd, options);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    if (node.kind === 'root') return StoreResult.error('is a directory');

    const at = nodeAt(node.inner) as Field | 'dir';
    if (at === 'dir') return StoreResult.error('is a directory');
    return StoreResult.ok({ account: node.account, field: at });
  }

  /** open 的各个分支共用：建句柄，返回 fd。 */
  private async newHandle(
    type: StoreType,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const handle = await StoreHandle.create(this.registry, type, path, options);
    return handle.ok ? StoreResult.ok(handle.value.fd) : handle;
  }

  // ----- 文件

  async open(
    cred: Credential,
    path: StorePath,
    options: StoreOptions,
  ): Promise<StoreResult<StoreFd>> {
    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;

    // 根目录谁都能列，写不了。
    if (node.kind === 'root') {
      if (options.write) return StoreResult.error('is a directory');
      return this.newHandle('d', path, options);
    }

    const at = nodeAt(node.inner) as Field | 'dir';
    if (at === 'dir') {
      if (options.write) return StoreResult.error('is a directory');
      if (options.read && !canEnter(cred, node.uid, node.inner))
        return StoreResult.error('permission denied');
      return this.newHandle('d', path, options);
    }

    if (options.read && !canRead(cred, node.uid, at))
      return StoreResult.error('permission denied');
    if (options.write && !canWrite(cred, node.uid, at))
      return StoreResult.error('permission denied');
    return this.newHandle('f', path, options);
  }

  async read(fd: StoreFd, options: ReadOptions): Promise<StoreResult<Bytes>> {
    const resolved = this.fileOf(fd, StoreOptions.read);
    if (!resolved.ok) return resolved;
    const { account, field } = resolved.value;
    return StoreResult.ok(Bytes.slice(Bytes.from(account[field]), options));
  }

  async write(
    fd: StoreFd,
    data: Bytes,
    options: WriteOptions,
  ): Promise<StoreResult<void>> {
    const resolved = this.fileOf(fd, StoreOptions.write);
    if (!resolved.ok) return resolved;
    const { account, field } = resolved.value;

    const text = Bytes.to(data);
    await this.kernel.commit(() => {
      account[field] = options.append ? account[field] + text : text;
    });
    return StoreResult.ok();
  }

  async readdir(fd: StoreFd): Promise<StoreResult<Segment[]>> {
    const resolved = this.nodeOf(fd, StoreOptions.read);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    if (node.kind === 'account' && nodeAt(node.inner) !== 'dir')
      return StoreResult.error('not a directory');

    if (node.kind === 'root')
      return StoreResult.ok([...this.accounts.keys()].sort());
    return StoreResult.ok([
      ...(node.inner.isRoot ? ACCOUNT_NAMES : SELFSPACE_NAMES),
    ]);
  }

  async close(fd: StoreFd): Promise<StoreResult<void>> {
    return this.kernel.commit(() => this.registry.unregisterHandle(fd));
  }

  // ----- 目录

  /** 任何人只能在根目录下建账号；更深的位置都是字段结构，建不出来。 */
  async mkdir(_cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const relative = path.relative;
    if (relative.length !== 1)
      return StoreResult.error(
        relative.isRoot ? 'already exists' : 'permission denied',
      );

    const uid = relative.at(0) as Segment;
    if (this.accounts.has(uid)) return StoreResult.error('already exists');

    await this.kernel.commit(() =>
      this.accounts.set(uid, { board: '', nickname: '', email: '' }),
    );
    return StoreResult.ok();
  }

  /** 只有本人能注销自己的账号：整条原子删除，不检查字段是否为空。 */
  async rmdir(cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const mine = this.own(cred, path);
    if (!mine.ok) return mine;

    await this.kernel.commit(() => this.accounts.delete(mine.value.uid));
    return StoreResult.ok();
  }

  /** 只有本人能改自己账号的名字，目标不能已存在。 */
  async rename(
    cred: Credential,
    from: StorePath,
    to: StorePath,
  ): Promise<StoreResult<void>> {
    const mine = this.own(cred, from);
    if (!mine.ok) return mine;

    const relative = to.relative;
    if (relative.length !== 1) return StoreResult.error('invalid argument');
    const uid = relative.at(0) as Segment;
    if (uid === mine.value.uid) return StoreResult.error('invalid argument');
    if (this.accounts.has(uid)) return StoreResult.error('already exists');

    await this.kernel.commit(() => {
      this.accounts.set(uid, mine.value.account);
      this.accounts.delete(mine.value.uid);
    });
    return StoreResult.ok();
  }

  /** 字段一律不能删：能读写不等于能删。 */
  async unlink(_cred: Credential, path: StorePath): Promise<StoreResult<void>> {
    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    if (node.kind === 'root' || nodeAt(node.inner) === 'dir')
      return StoreResult.error('is a directory');
    return StoreResult.error('permission denied');
  }

  /** stat 不判权限：能打开才能看内容，stat 只描述节点本身。 */
  async getattr(
    _cred: Credential,
    path: StorePath,
  ): Promise<StoreResult<StoreStat>> {
    const resolved = this.resolve(path);
    if (!resolved.ok) return resolved;
    const node = resolved.value;
    if (node.kind === 'root') return StoreResult.ok({ type: 'd', size: 0 });

    const at = nodeAt(node.inner) as Field | 'dir';
    if (at === 'dir') return StoreResult.ok({ type: 'd', size: 0 });
    const data = Bytes.from(node.account[at]);
    return StoreResult.ok({ type: 'f', size: data.length });
  }
}
