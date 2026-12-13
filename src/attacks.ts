import { setTimeout as sleep } from 'node:timers/promises';
import type { Browser, Page } from './browser.ts';
import { API, type Server } from './server.ts';

/** A new context, signed in as Ada by visiting the API itself (a first-party cookie). */
export async function signedInPage(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(`${API}/login`);
  return page;
}

async function until(check: () => boolean, ms = 3000) {
  for (let t = 0; t < ms && !check(); t += 25) await sleep(25);
}

// #region formPost
/** The classic CSRF: a page on `from` submits a hidden form to the API. No script reads anything. */
export async function formPost(
  page: Page,
  server: Server,
  from: string,
  fields: Record<string, string>,
) {
  await page.goto(`${from}/`);
  const before = server.hits.length;
  await page.run(`(() => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = '${API}/email';
    for (const [name, value] of Object.entries(${JSON.stringify(fields)})) {
      const input = document.createElement('input');
      input.name = name;
      input.value = value;
      form.append(input);
    }
    document.body.append(form);
    form.submit();
  })()`);
  await until(() => server.hits.slice(before).some((h) => h.method === 'POST' && h.status !== 0));
  return server.hits.slice(before);
}
// #endregion formPost

// #region readMe
/** A script on `from` asks for the signed-in user, cookies included, and tries to read the answer. */
export function readMe(page: Page, from: string) {
  return readFrom(page, from, `${API}/me`);
}
// #endregion readMe

export async function readFrom(page: Page, from: string, url: string) {
  await page.goto(`${from}/`);
  return page.run<{ read: boolean; status?: number; body?: unknown; error?: string }>(`
    fetch('${url}', { credentials: 'include' })
      .then(async (r) => ({ read: true, status: r.status, body: await r.json() }))
      .catch((e) => ({ read: false, error: String(e) }))`);
}

/** fetch() with a body type of `contentType`: text/plain is CORS-safelisted, application/json isn't. */
export async function fetchPost(
  page: Page,
  server: Server,
  from: string,
  contentType: string,
  body: string,
) {
  await page.goto(`${from}/`);
  const before = server.hits.length;
  const result = await page.run<{ read: boolean; status?: number; error?: string }>(`
    fetch('${API}/email', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': '${contentType}' },
      body: ${JSON.stringify(body)},
    })
      .then((r) => ({ read: true, status: r.status }))
      .catch((e) => ({ read: false, error: String(e) }))`);
  await sleep(100);
  return { result, hits: server.hits.slice(before) };
}

// #region stealToken
/** With the reflected origin, a script on evil.test reads the CSRF token, then sends it with the write. */
export async function stealTokenThenPost(page: Page, server: Server, from: string, email: string) {
  await page.goto(`${from}/`);
  const before = server.hits.length;
  const result = await page.run<{ token?: string; status?: number; error?: string }>(`
    (async () => {
      try {
        const { token } = await fetch('${API}/csrf', { credentials: 'include' }).then((r) => r.json());
        const r = await fetch('${API}/email', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ email: '${email}', _csrf: token }),
        });
        return { token, status: r.status };
      } catch (e) {
        return { error: String(e) };
      }
    })()`);
  return { result, hits: server.hits.slice(before) };
}
// #endregion stealToken
