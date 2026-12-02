import { StoreConstructor } from '@kernel';
import { AccountStore } from './account';
import { FsStore } from './fs';

export const stores: StoreConstructor[] = [AccountStore, FsStore];

export { AccountStore, FsStore };
