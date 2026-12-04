import assert from 'node:assert/strict';

/** 轮询到条件成立；超时用 assert.fail 报错。 */
export async function waitFor(
  check: () => boolean,
  label: string,
  timeout = 10000,
): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout)
      assert.fail(`timeout waiting for ${label}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
}
