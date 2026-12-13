import { setTimeout as sleep } from 'node:timers/promises';
import { fetchPost, formPost, readMe, signedInPage, stealTokenThenPost } from './attacks.ts';
import type { Browser } from './browser.ts';
import { APP, type Config, EVIL, type Server, SIBLING } from './server.ts';

export type Attack = 'form' | 'read' | 'text/plain fetch' | 'json fetch' | 'steal token';

export type Scenario = {
  attack: Attack;
  from: string;
  config: Partial<Config>;
  thirdPartyCookies?: 'allowed' | 'blocked';
  /** Wait this long after signing in before attacking (Chrome's two-minute Lax+POST window). */
  waitMs?: number;
  expect: string;
};

/** What happened, in words the table prints. */
export async function run(browser: Browser, server: Server, s: Scenario): Promise<string> {
  server.reset(s.config);
  const page = await signedInPage(browser);
  try {
    if (s.waitMs) await sleep(s.waitMs);
    const start = server.user.email;
    if (s.attack === 'read') {
      const r = await readMe(page, s.from);
      if (!r.read) return 'script blocked from reading';
      return r.status === 200
        ? `read ${(r.body as { email: string }).email}`
        : `read a ${r.status}`;
    }
    const hits =
      s.attack === 'form'
        ? await formPost(page, server, s.from, { email: 'mallory@evil.test' })
        : s.attack === 'steal token'
          ? (await stealTokenThenPost(page, server, s.from, 'mallory@evil.test')).hits
          : (
              await fetchPost(
                page,
                server,
                s.from,
                s.attack === 'json fetch' ? 'application/json' : 'text/plain',
                s.attack === 'json fetch'
                  ? '{"email":"mallory@evil.test"}'
                  : 'email=mallory@evil.test',
              )
            ).hits;
    const post = hits.find((h) => h.method === 'POST');
    const preflight = hits.some((h) => h.method === 'OPTIONS') ? ', preflight' : ', no preflight';
    if (!post) return `POST never sent${preflight}`;
    if (server.user.email !== start) return `email changed${preflight}`;
    if (post.handled) return `handler ran signed in${preflight}`;
    return `refused ${post.status}${preflight}`;
  } finally {
    await page.close();
  }
}

const allowlist = { cors: 'allowlist' } as const;
const reflect = { cors: 'reflect' } as const;

// #region scenarios
export const SCENARIOS: Scenario[] = [
  // CORS doesn't stop the write
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    expect: 'email changed, no preflight',
  },
  {
    attack: 'text/plain fetch',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    expect: 'handler ran signed in, no preflight',
  },
  {
    attack: 'json fetch',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    expect: 'POST never sent, preflight',
  },
  // CORS stops the read, unless it reflects the origin
  {
    attack: 'read',
    from: APP,
    config: { ...allowlist, sameSite: 'None' },
    expect: 'read ada@shop.test',
  },
  {
    attack: 'read',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    expect: 'script blocked from reading',
  },
  {
    attack: 'read',
    from: APP,
    config: { cors: 'wildcard', sameSite: 'None' },
    expect: 'script blocked from reading',
  },
  {
    attack: 'read',
    from: EVIL,
    config: { ...reflect, sameSite: 'None' },
    expect: 'read ada@shop.test',
  },
  {
    attack: 'read',
    from: EVIL,
    config: { ...reflect, sameSite: 'None' },
    thirdPartyCookies: 'blocked',
    expect: 'read a 401',
  },
  { attack: 'read', from: EVIL, config: { ...reflect, sameSite: 'Lax' }, expect: 'read a 401' },
  {
    attack: 'steal token',
    from: EVIL,
    config: { ...reflect, sameSite: 'None', csrfToken: true },
    expect: 'email changed, no preflight',
  },
  // What stops the write
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    thirdPartyCookies: 'blocked',
    expect: 'email changed, no preflight',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'Lax' },
    expect: 'refused 401, no preflight',
  },
  {
    attack: 'form',
    from: SIBLING,
    config: { ...allowlist, sameSite: 'Lax' },
    expect: 'email changed, no preflight',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'unset' },
    expect: 'email changed, no preflight',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None', csrfToken: true },
    expect: 'refused 403, no preflight',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None', originCheck: true },
    expect: 'refused 403, no preflight',
  },
  {
    attack: 'form',
    from: SIBLING,
    config: { ...allowlist, sameSite: 'Lax', originCheck: true },
    expect: 'refused 403, no preflight',
  },
];
// #endregion scenarios

/** Slow: the cookie with no SameSite, attacked once Chrome's two-minute Lax+POST window has passed. */
export const AFTER_TWO_MINUTES: Scenario = {
  attack: 'form',
  from: EVIL,
  config: { ...allowlist, sameSite: 'unset' },
  waitMs: 125_000,
  expect: 'refused 401, no preflight',
};

export function describe(s: Scenario): string {
  const c = s.config;
  const defense =
    [c.csrfToken && 'CSRF token', c.originCheck && 'Origin check'].filter(Boolean).join(', ') ||
    '-';
  return [
    `${s.attack} from ${new URL(s.from).host}`.padEnd(32),
    (c.cors ?? 'allowlist').padEnd(10),
    (c.sameSite ?? 'None').padEnd(7),
    (s.thirdPartyCookies ?? 'allowed').padEnd(8),
    defense.padEnd(13),
  ].join(' ');
}

export const HEADER = [
  'attack'.padEnd(32),
  'cors'.padEnd(10),
  'cookie'.padEnd(7),
  '3p cooks'.padEnd(8),
  'defense'.padEnd(13),
  'result',
].join(' ');
