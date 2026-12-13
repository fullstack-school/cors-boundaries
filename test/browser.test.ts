import assert from 'node:assert/strict';
import { after, before, describe as group, test } from 'node:test';
import { readMe, signedInPage } from '../src/attacks.ts';
import { Browser } from '../src/browser.ts';
import { AFTER_TWO_MINUTES, describe, run, SCENARIOS } from '../src/scenarios.ts';
import { EVIL, type Server, startServer } from '../src/server.ts';

let server: Server;
let browsers: Record<'allowed' | 'blocked', Browser>;

before(async () => {
  server = await startServer();
  browsers = {
    allowed: await Browser.launch(server.port, { thirdPartyCookies: 'allowed' }),
    blocked: await Browser.launch(server.port, { thirdPartyCookies: 'blocked' }),
  };
});

after(async () => {
  await browsers.allowed.close();
  await browsers.blocked.close();
  await server.close();
});

group('each attack in headless Chrome', () => {
  for (const s of SCENARIOS) {
    test(`${describe(s).replace(/\s+/g, ' ')}: ${s.expect}`, async () => {
      assert.equal(await run(browsers[s.thirdPartyCookies ?? 'allowed'], server, s), s.expect);
    });
  }

  test('under the allowlist the API still answers evil.test 200 with the data; the browser hides it', async () => {
    server.reset({ cors: 'allowlist', sameSite: 'None' });
    const page = await signedInPage(browsers.allowed);
    const r = await readMe(page, EVIL);
    await page.close();
    assert.equal(r.read, false);
    const hit = server.hits.find((h) => h.path === '/me');
    assert.deepEqual([hit?.origin, hit?.signedIn, hit?.status], [EVIL, true, 200]);
  });

  test('with no SameSite, the form fails once two minutes have passed (SLOW=1)', {
    skip: !process.env.SLOW,
  }, async () => {
    const s = AFTER_TWO_MINUTES;
    assert.equal(await run(browsers.allowed, server, s), s.expect);
  });
});
