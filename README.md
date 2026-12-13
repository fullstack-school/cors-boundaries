# cors-boundaries

[![ci](https://github.com/fullstack-school/cors-boundaries/actions/workflows/ci.yml/badge.svg)](https://github.com/fullstack-school/cors-boundaries/actions/workflows/ci.yml) [![Node 24.7+](https://img.shields.io/badge/node-24.7%2B-2f6f4f)](https://nodejs.org) [![Article](https://img.shields.io/badge/article-fullstack.school-2f6f4f)](https://fullstack.school/cors-vs-csrf/) [![Open in Codespaces](https://img.shields.io/badge/open_in-Codespaces-24292f?logo=github&logoColor=white)](https://codespaces.new/fullstack-school/cors-boundaries)

An Express API, its frontend and an attacker's page on three HTTPS sites, driven by headless Chrome, showing which cross-site requests CORS stops, which it doesn't, and what stops the rest.

```console
$ npm run matrix
attack                           cors       cookie  3p cooks defense       result
form from evil.test              allowlist  None    allowed  -             email changed, no preflight
text/plain fetch from evil.test  allowlist  None    allowed  -             handler ran signed in, no preflight
json fetch from evil.test        allowlist  None    allowed  -             POST never sent, preflight
read from evil.test              allowlist  None    allowed  -             script blocked from reading
read from evil.test              reflect    None    allowed  -             read ada@shop.test
steal token from evil.test       reflect    None    allowed  CSRF token    email changed, no preflight
form from evil.test              allowlist  Lax     allowed  -             refused 401, no preflight
form from blog.shop.test         allowlist  Lax     allowed  -             email changed, no preflight
form from evil.test              allowlist  None    allowed  Origin check  refused 403, no preflight
…
```

## What it shows

Measured on 13 December 2026 with Chrome 156.0.8078.129 (headless) on Linux 6.12, Node 24.23.0, Express 5.3.0, cors 2.8.6. The article is [Does CORS stop CSRF? What a browser test shows](https://fullstack.school/cors-vs-csrf/).

- With CORS locked to the frontend's one origin, a hidden form on `evil.test` changed the signed-in user's email. The API saw no preflight: a form POST is a request CORS lets through by design, and the session cookie went with it.
- CORS did stop the reads. A script on `evil.test` couldn't read `/me`, though the API answered it 200 with the data: the browser kept the response from the page. Node, like curl, read the same `/me` with a forged `Origin` header, because nothing outside a browser checks CORS.
- Reflecting the request's `Origin` with credentials (`origin: true` in the `cors` package) let `evil.test` read `/me`, and read the CSRF token and use it. It needed a `SameSite=None` cookie and third-party cookies allowed, which a regular Chrome window allows by default.
- None of six Claude Code runs given the "wildcard with credentials" error wrote the reflected origin: all six wrote an allowlist, and the three with a frontend on another site also added an `Origin` check on writes ([`agent-runs/`](agent-runs)).

## Run it

Needs Node 24.7 or later, `openssl`, and Chrome or Chromium (set `CHROME` to the binary if it isn't in a usual place). Nothing touches `/etc/hosts`: Chrome's `--host-rules` flag sends every `*.test` name to the local server.

<!-- run -->
```console
$ npm test
…
ℹ pass 25
ℹ fail 0
…
```

`npm run matrix` prints the whole table; [`results/2026-12-13/`](results/2026-12-13) has the run quoted here, the slow one and the two screenshots from `npm run screenshot`. `SLOW=1 npm run matrix` adds the case that waits two minutes after sign-in.

## Use it in your project

Pass the `cors` package the frontend's exact origins, never `origin: true`:

<!-- include: src/server.ts#corsOptions -->
```ts
const FRONTEND_ORIGINS = ['https://app.shop.test'];

const corsOptions = {
  // What a careful fix writes: the frontend's exact origin.
  allowlist: { origin: FRONTEND_ORIGINS, credentials: true },
  // The "quick fix": echo whatever Origin the request carries.
  reflect: { origin: true, credentials: true },
  // cors() defaults plus credentials: the browser refuses every credentialed read.
  wildcard: { origin: '*', credentials: true },
};
```

CORS doesn't guard writes, so refuse a state-changing request that comes from anywhere else:

<!-- include: src/server.ts#originCheck -->
```ts
// Refuse a state-changing request unless it comes from our own origin or the frontend's.
// Sec-Fetch-Site covers browsers that send it; Origin covers the rest.
function originCheck(req: Request, res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  const fromUs = req.get('sec-fetch-site') === 'same-origin';
  if (fromUs || (origin !== undefined && FRONTEND_ORIGINS.includes(origin))) return next();
  res.status(403).json({ error: 'cross-site request refused' });
}
```

## How it works

| File | What it does |
|---|---|
| [`src/server.ts`](src/server.ts) | One HTTPS server that answers by host name: the API on `api.shop.test` (sign-in, `/me`, `/csrf`, `POST /email`), the frontend on `app.shop.test`, a sibling site on `blog.shop.test`, the attacker on `evil.test`. Its CORS mode, cookie SameSite and defenses switch per test |
| [`src/browser.ts`](src/browser.ts) | Starts headless Chrome and drives it over the DevTools protocol with Node's own WebSocket: no browser library |
| [`src/attacks.ts`](src/attacks.ts) | Each attack as a page on one origin runs it: a hidden form, a credentialed `fetch()`, a `text/plain` and a JSON POST, a token theft |
| [`src/scenarios.ts`](src/scenarios.ts) | The table: attack, origin, config, and the result each one must produce |
| [`src/tls.ts`](src/tls.ts) | A throwaway self-signed certificate for the four names: `openssl` writes a new one on each run |
| [`agent-runs/`](agent-runs) | Six Claude Code runs (claude-sonnet-5-5, 13 Dec 2026): the app each got in `before/`, the `server.js` it left, the diff, and the prompt and reply in `transcript.md` |

Runs 1 to 3 got an app whose README puts the frontend on `http://localhost:5173`; runs 4 to 6 one on Vercel with the API on Render. Each got only the browser's CORS error and "Fix it."

## What the tests prove

- `test/browser.test.ts`: every row of the table, in Chrome: the form POST and the `text/plain` fetch reach the handler signed in with no preflight under a strict allowlist; the JSON POST is stopped at its preflight; the reflected origin hands `/me` and the CSRF token to `evil.test`; `SameSite=Lax` stops the form from `evil.test` but not from `blog.shop.test`; a cookie with no SameSite still goes with a cross-site form POST in its first two minutes; a CSRF token and the `Origin` check both refuse the form.
- `test/node.test.ts`: from Node, `/me` answers 200 to any `Origin`.
- `test/agent-runs.test.ts`: each agent's server, run as written, never sends `evil.test` back as an allowed origin; runs 4 to 6 refuse a signed-in write from `evil.test` with 403, runs 1 to 3 accept it.

## Limits

- One browser: Chrome 156 here, the runner's Chrome on GitHub Actions. MDN notes that the default third-party cookie policy differs between browsers; where they're blocked, the reflected-origin read fails, as it does here with them blocked. The form POST doesn't depend on that setting.
- The three sites are names on one loopback server. Real DNS, a CDN or a proxy that adds its own CORS headers aren't tested.
- The two-minute case waits 125 seconds, so `npm test` skips it unless `SLOW=1`.
- The agent runs are six samples from one model on one day, with one way of describing the problem.

MIT licence. Questions and corrections: [open an issue](https://github.com/fullstack-school/cors-boundaries/issues).
