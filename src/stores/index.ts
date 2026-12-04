import { StoreConstructor } from '@kernel';
import { AccountStore } from './account';
import { FsStore } from './fs';
import { GroupStore } from './group';

export const stores: StoreConstructor[] = [AccountStore, FsStore, GroupStore];

export { AccountStore, FsStore, GroupStore };
