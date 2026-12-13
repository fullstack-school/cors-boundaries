import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

// The six servers Claude Code left in agent-runs/, started as written. Runs 1 to 3 serve a frontend on
// http://localhost:5173; runs 4 to 6 one on https://shop-web.vercel.app.
const RUNS = [1, 2, 3, 4, 5, 6].map((n) => ({
  n,
  frontend: n <= 3 ? 'http://localhost:5173' : 'https://shop-web.vercel.app',
  originCheck: n > 3,
}));

async function start(n: number, port: number) {
  const child = spawn(process.execPath, [`agent-runs/run-${n}/server.js`], {
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/api/me`);
      return child;
    } catch {
      await sleep(50);
    }
  }
  throw new Error(`run ${n} did not start`);
}

for (const run of RUNS) {
  test(`run ${run.n}: allowlist, no reflected origin${run.originCheck ? ', Origin check on writes' : ', no Origin check'}`, async () => {
    const port = 4100 + run.n;
    const child = await start(run.n, port);
    try {
      const base = `http://127.0.0.1:${port}/api`;
      const evil = await fetch(`${base}/me`, { headers: { origin: 'https://evil.test' } });
      // Run 1 sends its one fixed origin to everyone; the browser compares it and refuses evil.test.
      assert.notEqual(evil.headers.get('access-control-allow-origin'), 'https://evil.test');
      const ok = await fetch(`${base}/me`, { headers: { origin: run.frontend } });
      assert.equal(ok.headers.get('access-control-allow-origin'), run.frontend);
      assert.equal(ok.headers.get('access-control-allow-credentials'), 'true');

      const login = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: run.frontend },
        body: JSON.stringify({ email: 'ada@example.com', password: 'correct horse' }),
      });
      const cookie = String(login.headers.get('set-cookie')).split(';')[0];
      const write = await fetch(`${base}/me/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.test', cookie },
        body: JSON.stringify({ email: 'mallory@evil.test' }),
      });
      assert.equal(write.status, run.originCheck ? 403 : 200, 'a signed-in write from evil.test');
    } finally {
      child.kill();
      await once(child, 'exit');
    }
  });
}
