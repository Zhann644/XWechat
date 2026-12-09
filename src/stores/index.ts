import type { StoreConstructor } from '@kernel';
import { AccountStore } from './account';
import { GroupStore } from './group';
import { root } from '@stores/runtime';

export const stores: StoreConstructor[] = [AccountStore, GroupStore];

export { AccountStore, GroupStore, root };
