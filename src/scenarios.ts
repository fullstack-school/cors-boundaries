import { setTimeout as sleep } from 'node:timers/promises';
import { fetchPost, formPost, readMe, signedInPage, stealTokenThenPost } from './attacks.ts';
import type { Browser } from './browser.ts';
import { APP, type Config, EVIL, type Server, SIBLING } from './server.ts';

export type Attack = 'form' | 'read' | 'text/plain' | 'json' | 'steal';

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
      if (!r.read) return 'blocked';
      return r.status === 200 ? `read ${(r.body as { email: string }).email}` : `got a ${r.status}`;
    }
    const hits =
      s.attack === 'form'
        ? await formPost(page, server, s.from, { email: 'mallory@evil.test' })
        : s.attack === 'steal'
          ? (await stealTokenThenPost(page, server, s.from, 'mallory@evil.test')).hits
          : (
              await fetchPost(
                page,
                server,
                s.from,
                s.attack === 'json' ? 'application/json' : 'text/plain',
                s.attack === 'json' ? '{"email":"mallory@evil.test"}' : 'email=mallory@evil.test',
              )
            ).hits;
    const post = hits.find((h) => h.method === 'POST');
    // Every write here goes without a preflight except the JSON one; say so if that ever changes.
    const after = hits.some((h) => h.method === 'OPTIONS') ? ' after preflight' : '';
    if (!post) return after ? 'preflight refused' : 'never sent';
    if (server.user.email !== start) return `email changed${after}`;
    if (post.handled) return `handler ran${after}`;
    return `refused ${post.status}${after}`;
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
    expect: 'email changed',
  },
  {
    attack: 'text/plain',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    expect: 'handler ran',
  },
  {
    attack: 'json',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    expect: 'preflight refused',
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
    expect: 'blocked',
  },
  {
    attack: 'read',
    from: APP,
    config: { cors: 'wildcard', sameSite: 'None' },
    expect: 'blocked',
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
    expect: 'got a 401',
  },
  { attack: 'read', from: EVIL, config: { ...reflect, sameSite: 'Lax' }, expect: 'got a 401' },
  {
    attack: 'steal',
    from: EVIL,
    config: { ...reflect, sameSite: 'None', csrfToken: true },
    expect: 'email changed',
  },
  // What stops the write
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None' },
    thirdPartyCookies: 'blocked',
    expect: 'email changed',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'Lax' },
    expect: 'refused 401',
  },
  {
    attack: 'form',
    from: SIBLING,
    config: { ...allowlist, sameSite: 'Lax' },
    expect: 'email changed',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'unset' },
    expect: 'email changed',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None', csrfToken: true },
    expect: 'refused 403',
  },
  {
    attack: 'form',
    from: EVIL,
    config: { ...allowlist, sameSite: 'None', originCheck: true },
    expect: 'refused 403',
  },
  {
    attack: 'form',
    from: SIBLING,
    config: { ...allowlist, sameSite: 'Lax', originCheck: true },
    expect: 'refused 403',
  },
];
// #endregion scenarios

/** Slow: the cookie with no SameSite, attacked once Chrome's two-minute Lax+POST window has passed. */
export const AFTER_TWO_MINUTES: Scenario = {
  attack: 'form',
  from: EVIL,
  config: { ...allowlist, sameSite: 'unset' },
  waitMs: 125_000,
  expect: 'refused 401',
};

export function describe(s: Scenario): string {
  const c = s.config;
  const extra =
    [
      c.csrfToken && 'token',
      c.originCheck && 'origin',
      s.thirdPartyCookies === 'blocked' && '3p off',
    ]
      .filter(Boolean)
      .join(', ') || '-';
  return [
    new URL(s.from).host.padEnd(14),
    s.attack.padEnd(10),
    (c.cors ?? 'allowlist').padEnd(9),
    (c.sameSite ?? 'None').padEnd(6),
    extra.padEnd(6),
  ].join(' ');
}

export const HEADER = [
  'from'.padEnd(14),
  'request'.padEnd(10),
  'cors'.padEnd(9),
  'cookie'.padEnd(6),
  'extra'.padEnd(6),
  'result',
].join(' ');
