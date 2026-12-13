import os from 'node:os';
import { Browser } from './browser.ts';
import { curlMe } from './curl.ts';
import { AFTER_TWO_MINUTES, describe, HEADER, run, SCENARIOS, type Scenario } from './scenarios.ts';
import { startServer } from './server.ts';

const server = await startServer();
const browsers = {
  allowed: await Browser.launch(server.port, { thirdPartyCookies: 'allowed' }),
  blocked: await Browser.launch(server.port, { thirdPartyCookies: 'blocked' }),
};
const list: Scenario[] = process.env.SLOW ? [...SCENARIOS, AFTER_TWO_MINUTES] : SCENARIOS;
let wrong = 0;
console.log(HEADER);
for (const s of list) {
  const got = await run(browsers[s.thirdPartyCookies ?? 'allowed'], server, s);
  if (got !== s.expect) wrong++;
  const wait = s.waitMs ? ` (after ${s.waitMs / 1000} s)` : '';
  console.log(`${describe(s)} ${got}${wait}${got === s.expect ? '' : `  (expected: ${s.expect})`}`);
}
server.reset();
const curl = await curlMe(server.port);
console.log(`\nfrom Node, Origin: https://evil.test, allowlist: ${curl.status} ${curl.body}`);
console.log(
  `access-control-allow-origin: ${curl.headers['access-control-allow-origin'] ?? '(none)'}`,
);
console.log(
  `\n${browsers.allowed.version}, ${os.platform()} ${os.release()} ${os.arch()}, Node ${process.version}`,
);
await browsers.allowed.close();
await browsers.blocked.close();
await server.close();
process.exitCode = wrong ? 1 : 0;
