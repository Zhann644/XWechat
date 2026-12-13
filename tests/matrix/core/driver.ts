import assert from 'node:assert/strict';
import {
  Bytes,
  ReadDirOptions,
  ReadOptions,
  StoreOptions,
  StorePath,
  WriteOptions,
} from '@kernel';
import { Path } from '@utils/path';
import type { Store, StoreResult } from '@kernel';
import {
  ACCOUNT_ACTORS,
  GROUP_ACTORS,
  accountNodes,
  groupNodes,
} from './manifest';
import { buildAccountCases, buildGroupCases } from './cases';
import { createAccountFixture, createGroupFixture } from '@matrix/fixtures';
import type { MatrixCase, MatrixResult } from './types';

const INVALID_FD = 'missing-fd';

function normalize(result: StoreResult<unknown>): MatrixResult {
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

function pathOf(value: string): StorePath {
  const parsed = Path.from(value);
  if (parsed === undefined) assert.fail(`invalid path: ${value}`);
  return StorePath.of(parsed);
}

async function runCase(
  store: Store,
  actors: Readonly<
    Record<string, { readonly uid: string; readonly token: string }>
  >,
  testCase: MatrixCase,
): Promise<MatrixResult> {
  const credential = actors[testCase.actor] ?? { uid: '', token: '' };

  if (testCase.action === 'open')
    return normalize(
      await store.open(
        credential,
        pathOf(testCase.path),
        testCase.options ?? StoreOptions.read,
      ),
    );

  if (testCase.action === 'watch') {
    const result = await store.watch(credential, pathOf(testCase.path), {
      recursive: false,
    });
    if (result.ok) await store.close(result.value);
    return normalize(result);
  }

  if (
    testCase.action === 'read' ||
    testCase.action === 'write' ||
    testCase.action === 'readdir' ||
    testCase.action === 'close'
  ) {
    let fd = INVALID_FD;
    if (testCase.fdMode !== 'invalid') {
      const fdActor = testCase.fdActor ?? testCase.actor;
      const credential = actors[fdActor] ?? { uid: '', token: '' };
      const preferred =
        testCase.options ??
        (testCase.action === 'write' ? StoreOptions.write : StoreOptions.read);
      const alternate = preferred.write
        ? StoreOptions.read
        : StoreOptions.write;

      let opened = await store.open(
        credential,
        pathOf(testCase.path),
        preferred,
      );
      if (!opened.ok)
        opened = await store.open(credential, pathOf(testCase.path), alternate);

      if (opened.ok) fd = opened.value;
      if (opened.ok && testCase.fdMode === 'closed')
        await store.close(opened.value);
    }

    switch (testCase.action) {
      case 'read':
        return normalize(await store.read(fd, ReadOptions.all));
      case 'write':
        return normalize(
          await store.write(
            fd,
            Bytes.from(testCase.bytes ?? '{}'),
            WriteOptions.overwrite,
          ),
        );
      case 'readdir':
        return normalize(await store.readdir(fd, ReadDirOptions.all));
      case 'close':
        return normalize(await store.close(fd));
    }
  }

  const from = pathOf(testCase.path);
  switch (testCase.action) {
    case 'getattr':
      return normalize(await store.getattr(credential, from));
    case 'mkdir':
      return normalize(await store.mkdir(credential, from));
    case 'unlink':
      return normalize(await store.unlink(credential, from));
    case 'rmdir':
      return normalize(await store.rmdir(credential, from));
    case 'rename':
      return normalize(
        await store.rename(
          credential,
          from,
          pathOf(testCase.to ?? testCase.path),
        ),
      );
    default:
      return { ok: false, error: 'invalid argument' };
  }
}

async function runAccountMatrix(): Promise<Record<string, MatrixResult>> {
  const base = await createAccountFixture();
  const nodes = accountNodes(base);
  base.dispose();

  const results: Record<string, MatrixResult> = {};
  for (const nodeIndex of nodes.keys()) {
    const fixture = await createAccountFixture();
    const node = accountNodes(fixture)[nodeIndex];
    if (node === undefined) assert.fail(`missing account node ${nodeIndex}`);
    const cases = buildAccountCases([node], ACCOUNT_ACTORS);
    for (const testCase of cases)
      results[testCase.id] = await runCase(
        fixture.store,
        fixture.actors,
        testCase,
      );

    fixture.dispose();
  }
  return results;
}

async function runGroupMatrix(): Promise<Record<string, MatrixResult>> {
  const base = await createGroupFixture();
  const nodes = groupNodes(base);
  base.dispose();

  const results: Record<string, MatrixResult> = {};
  for (const nodeIndex of nodes.keys()) {
    const fixture = await createGroupFixture();
    const node = groupNodes(fixture)[nodeIndex];
    if (node === undefined) assert.fail(`missing group node ${nodeIndex}`);
    const cases = buildGroupCases([node], GROUP_ACTORS);
    for (const testCase of cases)
      results[testCase.id] = await runCase(
        fixture.store,
        fixture.actors,
        testCase,
      );

    fixture.dispose();
  }
  return results;
}

export async function probeAccount(): Promise<Record<string, MatrixResult>> {
  return runAccountMatrix();
}

export async function probeGroup(): Promise<Record<string, MatrixResult>> {
  return runGroupMatrix();
}
