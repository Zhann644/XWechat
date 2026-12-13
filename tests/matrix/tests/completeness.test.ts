import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_ACTORS,
  GROUP_ACTORS,
  accountNodes,
  groupNodes,
} from '@matrix/core/manifest';
import { buildAccountCases, buildGroupCases } from '@matrix/core/cases';
import { createAccountFixture, createGroupFixture } from '@matrix/fixtures';
import type { MatrixAction, MatrixCase, MatrixNode } from '@matrix/core/types';

const ACTIONS: readonly MatrixAction[] = [
  'open',
  'read',
  'write',
  'readdir',
  'getattr',
  'unlink',
  'rmdir',
  'rename',
  'mkdir',
  'close',
  'watch',
];

function assertComplete(
  name: string,
  nodes: readonly MatrixNode[],
  cases: readonly MatrixCase[],
): void {
  const ids = new Set<string>();
  for (const testCase of cases) {
    assert.equal(ids.has(testCase.id), false, `duplicate case: ${testCase.id}`);
    ids.add(testCase.id);
  }

  for (const node of nodes) {
    const actions = new Set(
      cases
        .filter((testCase) => testCase.node === node.id)
        .map((testCase) => testCase.action),
    );
    for (const action of ACTIONS)
      assert.equal(
        actions.has(action),
        true,
        `${name} ${node.id} missing action ${action}`,
      );
  }

  assert.ok(cases.length > 0);
}

test('account matrix 覆盖每个 path 的全部 action', async () => {
  const fixture = await createAccountFixture();
  try {
    const nodes = accountNodes(fixture);
    const cases = buildAccountCases(nodes, ACCOUNT_ACTORS);
    assertComplete('account', nodes, cases);
  } finally {
    fixture.dispose();
  }
});

test('group matrix 覆盖每个 path 的全部 action', async () => {
  const fixture = await createGroupFixture();
  try {
    const nodes = groupNodes(fixture);
    const cases = buildGroupCases(nodes, GROUP_ACTORS);
    assertComplete('group', nodes, cases);
  } finally {
    fixture.dispose();
  }
});
