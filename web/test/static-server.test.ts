import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startStaticServer } from './helpers';

test(
  '静态服务：页面、配置、CSP 与 /ws 不代理',
  { timeout: 60000 },
  async (t) => {
    const server = await startStaticServer('ws://127.0.0.1:3081/ws');
    t.after(async () => {
      await server.close();
    });

    const base = `http://127.0.0.1:${server.port}`;

    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200);
    assert.equal(index.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(index.headers.get('cache-control'), 'no-store');
    const html = await index.text();
    assert.match(html, /xwechat/);
    assert.match(html, /\/client\/main\.js/);
    assert.match(html, /id="message-list"/);
    assert.match(html, /id="form-register"/);
    assert.doesNotMatch(html, /guest-token/);

    const csp = index.headers.get('content-security-policy') ?? '';
    assert.match(csp, /connect-src 'self' ws:\/\/127\.0\.0\.1:3081/);

    const config = await fetch(`${base}/api/config`);
    assert.equal(config.status, 200);
    assert.deepEqual(await config.json(), {
      gatewayUrl: 'ws://127.0.0.1:3081/ws',
    });
    assert.equal(config.headers.get('cache-control'), 'no-store');

    const style = await fetch(`${base}/style.css`);
    assert.equal(style.status, 200);
    assert.match(style.headers.get('content-type') ?? '', /text\/css/);

    const script = await fetch(`${base}/client/main.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type') ?? '', /javascript/);

    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true, static: 'xwechat-web' });

    // 静态服务不提供 /ws 代理。
    const wsPath = await fetch(`${base}/ws`);
    assert.equal(wsPath.status, 404);

    const missing = await fetch(`${base}/no-such-file`);
    assert.equal(missing.status, 404);
  },
);
