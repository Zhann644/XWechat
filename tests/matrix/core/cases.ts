import { StoreOptions } from '@kernel';
import type { AccountActor, GroupActor } from '@matrix/fixtures';
import type {
  MatrixAction,
  MatrixCase,
  MatrixNode,
  MatrixStore,
} from './types';

const OPEN_VARIANTS = [
  { suffix: 'r', options: StoreOptions.read },
  { suffix: 'w', options: StoreOptions.write },
  { suffix: 'rw', options: StoreOptions.readWrite },
] as const;

const FD_ACTIONS = ['read', 'write', 'readdir', 'close'] as const;
const DIRECT_ACTIONS = [
  'getattr',
  'mkdir',
  'rename',
  'unlink',
  'rmdir',
] as const;
const FD_MODES = ['valid', 'closed', 'invalid'] as const;

function caseId(
  store: MatrixStore,
  node: string,
  actor: string,
  action: MatrixAction,
  suffix = '',
  fdMode?: string,
): string {
  return [
    store,
    node,
    action,
    actor,
    suffix === '' ? 'none' : suffix,
    fdMode ?? 'none',
  ].join('/');
}

function addOpenCases(
  cases: MatrixCase[],
  store: MatrixStore,
  node: MatrixNode,
  actors: readonly string[],
): void {
  for (const actor of actors)
    for (const variant of OPEN_VARIANTS)
      cases.push({
        id: caseId(store, node.id, actor, 'open', variant.suffix),
        store,
        node: node.id,
        path: node.path,
        actor,
        action: 'open',
        options: variant.options,
      });
}

function addFdCases(
  cases: MatrixCase[],
  store: MatrixStore,
  node: MatrixNode,
  fdActor: string,
  payload: string,
): void {
  for (const action of FD_ACTIONS) {
    const options =
      action === 'write'
        ? StoreOptions.write
        : action === 'read' || action === 'readdir'
          ? StoreOptions.read
          : StoreOptions.read;

    for (const fdMode of FD_MODES)
      cases.push({
        id: caseId(store, node.id, fdActor, action, '', fdMode),
        store,
        node: node.id,
        path: node.path,
        actor: fdActor,
        action,
        options,
        fdMode,
        fdActor,
        bytes: payload,
      });
  }
}

function addDirectCases(
  cases: MatrixCase[],
  store: MatrixStore,
  node: MatrixNode,
  actors: readonly string[],
): void {
  for (const actor of actors)
    for (const action of DIRECT_ACTIONS) {
      const to = node.path === '/' ? '/renamed' : `${node.path}/renamed`;
      cases.push({
        id: caseId(store, node.id, actor, action),
        store,
        node: node.id,
        path: node.path,
        actor,
        action,
        to,
      });
    }
}

function accountFdActor(node: MatrixNode): AccountActor {
  if (node.id === 'verify') return 'gateway';
  if (node.id === 'login') return 'loginAlice';
  if (node.id === 'continue' || node.id === 'account') return 'alice';
  if (node.id === 'continueUid' || node.id === 'continueToken') return 'alice';
  if (
    node.id === 'uxid' ||
    node.id === 'nickname' ||
    node.id === 'email' ||
    node.id === 'password' ||
    node.id === 'missingField'
  )
    return 'alice';
  if (node.id === 'missing') return 'alice';
  return 'guest';
}

function groupFdActor(node: MatrixNode): GroupActor {
  if (
    node.id.endsWith('/message') ||
    node.id.endsWith('/messageBody') ||
    node.id.endsWith('/messageSender') ||
    node.id.endsWith('/messageCreatedAt')
  )
    return 'member';
  return 'owner';
}

function accountPayload(node: MatrixNode): string {
  switch (node.id) {
    case 'register':
    case 'login':
      return 'secret';
    case 'password':
      return 'secret';
    case 'uxid':
      return 'uxid_abcdefgh';
    case 'nickname':
    case 'email':
      return 'x';
    default:
      return '{}';
  }
}

function groupPayload(node: MatrixNode): string {
  if (node.id.endsWith('/name') || node.id.endsWith('/gxid')) return 'x';
  if (node.id.endsWith('/settingsVisibility')) return 'public';
  if (node.id.endsWith('/settingsMemberRole')) return 'member';
  if (node.id.endsWith('/settingsNonMemberRole')) return 'visitor';
  if (node.id.endsWith('/settingsFormerOwnerRole')) return 'admin';
  if (node.id.endsWith('/settingsRoleRank')) return '0';
  if (node.id.endsWith('/member')) return 'member';
  if (node.id.endsWith('/owner')) return 'u-member';
  if (node.id.endsWith('/messages')) return 'x';
  if (node.id.endsWith('/invites')) return '';
  if (node.id.endsWith('/application')) return 'approved';
  if (node.id.endsWith('/applications')) return 'approved';
  return '{}';
}

function addWatchCases(
  cases: MatrixCase[],
  store: MatrixStore,
  node: MatrixNode,
  actors: readonly string[],
): void {
  for (const actor of actors)
    cases.push({
      id: caseId(store, node.id, actor, 'watch'),
      store,
      node: node.id,
      path: node.path,
      actor,
      action: 'watch',
    });
}

export function buildAccountCases(
  nodes: readonly MatrixNode[],
  actors: readonly AccountActor[],
): MatrixCase[] {
  const cases: MatrixCase[] = [];
  for (const node of nodes) {
    addOpenCases(cases, 'account', node, actors);
    addFdCases(
      cases,
      'account',
      node,
      accountFdActor(node),
      accountPayload(node),
    );
    addDirectCases(cases, 'account', node, actors);
    addWatchCases(cases, 'account', node, actors);
  }
  return cases;
}

export function buildGroupCases(
  nodes: readonly MatrixNode[],
  actors: readonly GroupActor[],
): MatrixCase[] {
  const cases: MatrixCase[] = [];
  for (const node of nodes) {
    addOpenCases(cases, 'group', node, actors);
    addFdCases(cases, 'group', node, groupFdActor(node), groupPayload(node));
    addDirectCases(cases, 'group', node, actors);
    addWatchCases(cases, 'group', node, actors);
  }
  return cases;
}
