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
import { probeAccount, probeGroup } from '@matrix/core/driver';
import type {
  MatrixAction,
  MatrixCase,
  MatrixNode,
  MatrixResult,
} from '@matrix/core/types';

const FD_ACTIONS: readonly MatrixAction[] = [
  'read',
  'write',
  'readdir',
  'close',
];

function optionsOf(testCase: MatrixCase): string {
  if (testCase.options === undefined) return 'none';
  return `${testCase.options.read ? 'r' : ''}${testCase.options.write ? 'w' : ''}`;
}

function findCase(
  cases: readonly MatrixCase[],
  node: string,
  action: MatrixAction,
  actor: string,
  options?: string,
): MatrixCase | undefined {
  return cases.find(
    (testCase) =>
      testCase.node === node &&
      testCase.action === action &&
      testCase.actor === actor &&
      (options === undefined || optionsOf(testCase) === options),
  );
}

function resultOf(
  cases: readonly MatrixCase[],
  results: Readonly<Record<string, MatrixResult>>,
  node: string,
  action: MatrixAction,
  actor: string,
  options?: string,
): MatrixResult {
  const testCase = findCase(cases, node, action, actor, options);
  assert.ok(testCase, `missing case ${node}/${action}/${actor}`);
  if (testCase === undefined) assert.fail('unreachable');
  const result = results[testCase.id];
  assert.ok(result, `missing result ${testCase.id}`);
  if (result === undefined) assert.fail('unreachable');
  return result;
}

function assertError(result: MatrixResult, error?: string): void {
  assert.equal(result.ok, false);
  if (!result.ok && error !== undefined) assert.equal(result.error, error);
}

function assertOk(result: MatrixResult): void {
  assert.equal(result.ok, true);
}

function isFailure(result: MatrixResult | undefined, error?: string): boolean {
  return (
    result !== undefined &&
    !result.ok &&
    (error === undefined || result.error === error)
  );
}

function assertMatrixShape(
  nodes: readonly MatrixNode[],
  cases: readonly MatrixCase[],
  results: Readonly<Record<string, MatrixResult>>,
): void {
  assert.equal(cases.length, Object.keys(results).length);
  const ids = new Set(cases.map((testCase) => testCase.id));
  for (const testCase of cases) {
    const result = results[testCase.id];
    assert.ok(result, `missing result ${testCase.id}`);
  }
  for (const id of Object.keys(results))
    assert.equal(ids.has(id), true, `extra result ${id}`);

  for (const testCase of cases)
    if (
      FD_ACTIONS.includes(testCase.action) &&
      (testCase.fdMode === 'closed' || testCase.fdMode === 'invalid')
    ) {
      const result = results[testCase.id];
      assert.ok(result);
      if (result !== undefined) assertError(result, 'fd not exists');
    }

  for (const node of nodes) {
    if (node.kind === 'dir') {
      const reads = cases.filter(
        (testCase) =>
          testCase.node === node.id &&
          testCase.action === 'read' &&
          testCase.fdMode === 'valid',
      );
      assert.ok(
        reads.some((testCase) =>
          isFailure(results[testCase.id], 'is a directory'),
        ),
        `${node.id} has no directory read denial`,
      );
    }
    if (node.kind === 'file') {
      const readdirs = cases.filter(
        (testCase) =>
          testCase.node === node.id &&
          testCase.action === 'readdir' &&
          testCase.fdMode === 'valid',
      );
      assert.ok(
        readdirs.some((testCase) => isFailure(results[testCase.id])),
        `${node.id} has no file readdir denial`,
      );
    }
  }

  for (const action of ['mkdir', 'rename'] as const)
    for (const testCase of cases.filter(
      (testCase) => testCase.action === action,
    )) {
      const result = results[testCase.id];
      assert.ok(result);
      if (result !== undefined) assertError(result);
    }
}

test(
  'account matrix 覆盖且行为符合权限不变量',
  { timeout: 30000 },
  async () => {
    const fixture = await createAccountFixture();
    try {
      const nodes = accountNodes(fixture);
      const cases = buildAccountCases(nodes, ACCOUNT_ACTORS);
      const results = await probeAccount();
      assertMatrixShape(nodes, cases, results);

      assertOk(resultOf(cases, results, 'token', 'open', 'anon', 'r'));
      assertError(resultOf(cases, results, 'token', 'open', 'anon', 'w'));

      assertOk(resultOf(cases, results, 'verify', 'open', 'gateway', 'w'));
      assertError(resultOf(cases, results, 'verify', 'open', 'guest', 'w'));
      assertOk(resultOf(cases, results, 'uidof', 'open', 'guest', 'r'));
      assertError(resultOf(cases, results, 'uidof', 'open', 'guest', 'w'));

      assertOk(resultOf(cases, results, 'email', 'open', 'alice', 'r'));
      assertError(resultOf(cases, results, 'email', 'open', 'guest', 'r'));
      assertError(resultOf(cases, results, 'password', 'open', 'alice', 'r'));
      assertError(resultOf(cases, results, 'account', 'watch', 'alice'));
    } finally {
      fixture.dispose();
    }
  },
);

test(
  'group matrix 覆盖且行为符合 visibility 不变量',
  { timeout: 30000 },
  async () => {
    const fixture = await createGroupFixture();
    try {
      const nodes = groupNodes(fixture);
      const cases = buildGroupCases(nodes, GROUP_ACTORS);
      const results = await probeGroup();
      assertMatrixShape(nodes, cases, results);

      assertOk(
        resultOf(cases, results, 'private/group', 'open', 'outsider', 'r'),
      );
      assertOk(
        resultOf(cases, results, 'public/group', 'open', 'outsider', 'r'),
      );

      assertOk(
        resultOf(cases, results, 'private/members', 'open', 'outsider', 'r'),
      );
      assertOk(
        resultOf(cases, results, 'public/members', 'open', 'outsider', 'r'),
      );

      for (const visibility of ['private', 'public'] as const)
        assertError(
          resultOf(
            cases,
            results,
            `${visibility}/messages`,
            'open',
            'outsider',
            'r',
          ),
        );

      assertOk(
        resultOf(cases, results, 'private/settings', 'open', 'member', 'r'),
      );
      assertError(
        resultOf(cases, results, 'private/settings', 'open', 'outsider', 'r'),
      );
      assertOk(resultOf(cases, results, 'gidof', 'open', 'owner', 'r'));
      assertOk(resultOf(cases, results, 'gidof', 'open', 'guest', 'r'));

      assertOk(
        resultOf(cases, results, 'private/messages', 'watch', 'member'),
      );
      assertError(
        resultOf(cases, results, 'private/messages', 'watch', 'outsider'),
      );
      assertError(resultOf(cases, results, 'private/group', 'watch', 'owner'));
    } finally {
      fixture.dispose();
    }
  },
);
