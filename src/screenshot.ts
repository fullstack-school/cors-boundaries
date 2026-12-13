import { setTimeout as sleep } from 'node:timers/promises';
import { signedInPage } from './attacks.ts';
import { Browser } from './browser.ts';
import { type CorsMode, startServer } from './server.ts';

// node src/screenshot.ts <dir>: evil.test/steal opened by a signed-in user, under the allowlist and the reflected origin.
const dir = process.argv[2] ?? '.';
const server = await startServer();
const browser = await Browser.launch(server.port);
for (const cors of ['allowlist', 'reflect'] as CorsMode[]) {
  server.reset({ cors, sameSite: 'None' });
  const page = await signedInPage(browser);
  await page.goto('https://evil.test/steal');
  for (let i = 0; i < 40 && (await page.run<string>('document.title')) !== 'done'; i++)
    await sleep(50);
  await page.screenshot(`${dir}/steal-${cors}.png`, 640, 260);
  await page.close();
}
await browser.close();
await server.close();
