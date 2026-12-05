import type {
  AccountActor,
  AccountFixture,
  GroupActor,
  GroupFixture,
} from '../fixtures';
import type { MatrixNode } from './types';

export const ACCOUNT_ACTORS: readonly AccountActor[] = [
  'anon',
  'guest',
  'alice',
  'bob',
  'loginAlice',
  'gateway',
];

export const GROUP_ACTORS: readonly GroupActor[] = [
  'owner',
  'admin',
  'member',
  'outsider',
  'guest',
  'anon',
];

export function accountNodes(fixture: AccountFixture): MatrixNode[] {
  const uid = fixture.aliceUid;
  return [
    { id: 'root', path: '/', kind: 'dir' },
    { id: 'token', path: '/token', kind: 'file' },
    { id: 'register', path: '/register', kind: 'file' },
    { id: 'login', path: '/login', kind: 'file' },
    { id: 'continue', path: '/continue', kind: 'file' },
    { id: 'logout', path: '/logout', kind: 'file' },
    { id: 'verify', path: '/verify', kind: 'file' },
    { id: 'uidof', path: `/uidof/${fixture.aliceUxid}`, kind: 'file' },
    { id: 'account', path: `/${uid}`, kind: 'dir' },
    { id: 'uxid', path: `/${uid}/uxid`, kind: 'file' },
    { id: 'nickname', path: `/${uid}/nickname`, kind: 'file' },
    { id: 'email', path: `/${uid}/email`, kind: 'file' },
    { id: 'password', path: `/${uid}/password`, kind: 'file' },
    { id: 'missing', path: '/missing-account', kind: 'missing' },
    {
      id: 'missingField',
      path: `/${uid}/missing-field`,
      kind: 'missing',
    },
  ];
}

export function groupNodes(fixture: GroupFixture): MatrixNode[] {
  const nodes: MatrixNode[] = [
    { id: 'root', path: '/', kind: 'dir' },
    { id: 'create', path: '/create', kind: 'file' },
    { id: 'discover', path: '/discover', kind: 'dir' },
    {
      id: 'gidof',
      path: `/gidof/${fixture.groups.public.gxid}`,
      kind: 'file',
    },
    { id: 'missing', path: '/missing-group', kind: 'missing' },
    { id: 'missingChild', path: '/missing-group/name', kind: 'missing' },
  ];

  for (const visibility of ['private', 'meta', 'public'] as const) {
    const group = fixture.groups[visibility];
    const gid = group.gid;
    nodes.push(
      { id: `${visibility}/group`, path: `/${gid}`, kind: 'dir' },
      { id: `${visibility}/name`, path: `/${gid}/name`, kind: 'file' },
      { id: `${visibility}/gxid`, path: `/${gid}/gxid`, kind: 'file' },
      { id: `${visibility}/owner`, path: `/${gid}/owner`, kind: 'file' },
      {
        id: `${visibility}/settings`,
        path: `/${gid}/settings`,
        kind: 'file',
      },
      { id: `${visibility}/members`, path: `/${gid}/members`, kind: 'dir' },
      {
        id: `${visibility}/member`,
        path: `/${gid}/members/u-owner`,
        kind: 'file',
      },
      {
        id: `${visibility}/messages`,
        path: `/${gid}/messages`,
        kind: 'dir',
      },
      {
        id: `${visibility}/message`,
        path: `/${gid}/messages/${group.mid}`,
        kind: 'file',
      },
      {
        id: `${visibility}/invites`,
        path: `/${gid}/invites`,
        kind: 'dir',
      },
      {
        id: `${visibility}/invite`,
        path: `/${gid}/invites/${group.invite}`,
        kind: 'file',
      },
      {
        id: `${visibility}/applications`,
        path: `/${gid}/applications`,
        kind: 'dir',
      },
      {
        id: `${visibility}/application`,
        path: `/${gid}/applications/u-outsider`,
        kind: 'file',
      },
      { id: `${visibility}/apply`, path: `/${gid}/apply`, kind: 'file' },
      { id: `${visibility}/join`, path: `/${gid}/join`, kind: 'file' },
      { id: `${visibility}/leave`, path: `/${gid}/leave`, kind: 'file' },
    );
  }

  return nodes;
}
