import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GatewaySocket, XwechatClient } from '../client/gateway';
import type { Credential, Outcome } from '../client/protocol';
import { startStack } from './helpers';

function must<T>(result: Outcome<T>, label: string): T {
  if (!result.ok) assert.fail(`${label}: ${result.error}`);
  return result.value;
}

test(
  '自动游客 token：register 自动获取 guest、注册并 continue',
  { timeout: 60000 },
  async (t) => {
    const stack = await startStack();
    const socket = await GatewaySocket.connect(
      `ws://127.0.0.1:${stack.gatewayPort}/ws`,
    );
    if (typeof socket === 'string') assert.fail(socket);
    const client = new XwechatClient(socket);
    t.after(async () => {
      client.close();
      await stack.stop();
    });

    assert.equal(client.currentCredential === undefined, true);
    const session: Credential = must(
      await client.register('auto-guest-password'),
      'register without explicit guest',
    );
    assert.equal(session.uid.length > 0, true);
    assert.equal(client.currentCredential?.uid, session.uid);

    const profile = must(await client.readProfile(), 'read profile');
    assert.equal(profile.uid, session.uid);

    const continued = must(await client.continueSession(), 'continue');
    assert.equal(continued.uid, session.uid);
  },
);
