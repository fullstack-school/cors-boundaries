import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curlMe } from '../src/curl.ts';
import { startServer } from '../src/server.ts';

test('outside a browser CORS does nothing: Node reads /me with Origin: https://evil.test', async () => {
  const server = await startServer();
  const r = await curlMe(server.port);
  await server.close();
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).email, 'ada@shop.test');
  assert.equal(r.headers['access-control-allow-origin'], undefined);
});
