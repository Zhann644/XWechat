import type { Kernel, StoreConstructor } from '@kernel';
import { Path } from '@utils/path';
import { AccountStore } from './account';
import { GroupStore } from './group';
import { root } from '@stores/runtime';

export const stores: StoreConstructor[] = [AccountStore, GroupStore];

export function mountStores(kernel: Kernel): void {
  root.mount(Path.from('/account') as Path, new AccountStore(kernel));
  root.mount(Path.from('/group') as Path, new GroupStore(kernel));
}

export { AccountStore, GroupStore, root };
