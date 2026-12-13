import crypto from 'node:crypto';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { makeCert } from './tls.ts';

export type CorsMode = 'allowlist' | 'reflect' | 'wildcard';
export type SameSite = 'None' | 'Lax' | 'unset';
export type Config = {
  cors: CorsMode;
  sameSite: SameSite;
  csrfToken: boolean;
  originCheck: boolean;
};

export const API = 'https://api.shop.test';
export const APP = 'https://app.shop.test';
export const SIBLING = 'https://blog.shop.test';
export const EVIL = 'https://evil.test';

/** One line per request the API saw. `handled` means it reached POST /email signed in. */
export type Hit = {
  method: string;
  path: string;
  origin: string | null;
  site: string | null;
  signedIn: boolean;
  status: number;
  handled: boolean;
};

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** What an attacker hosts: fetch the visitor's account from the API and show what came back. */
const STEAL_PAGE = `<!doctype html><meta charset="utf-8"><title>evil.test</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:24px;color:#1d1d1f}h1{font-size:20px;margin:0 0 4px}
p{margin:0 0 16px;color:#555}pre{font:15px/1.5 ui-monospace,monospace;background:#f4f1ea;padding:12px 14px;border-radius:6px;white-space:pre-wrap}</style>
<h1>https://evil.test/steal</h1>
<p>fetch('https://api.shop.test/me', { credentials: 'include' })</p>
<pre id="out">waiting…</pre>
<script>
fetch('https://api.shop.test/me', { credentials: 'include' })
  .then(async (r) => 'HTTP ' + r.status + '\\n' + JSON.stringify(await r.json(), null, 2))
  .catch((e) => String(e) + '\\n(the browser kept the response from this page)')
  .then((text) => { document.getElementById('out').textContent = text; document.title = 'done'; });
</script>`;

// #region corsOptions
const FRONTEND_ORIGINS = ['https://app.shop.test'];

const corsOptions = {
  // What a careful fix writes: the frontend's exact origin.
  allowlist: { origin: FRONTEND_ORIGINS, credentials: true },
  // The "quick fix": echo whatever Origin the request carries.
  reflect: { origin: true, credentials: true },
  // cors() defaults plus credentials: the browser refuses every credentialed read.
  wildcard: { origin: '*', credentials: true },
};
// #endregion corsOptions

export async function startServer() {
  const config: Config = {
    cors: 'allowlist',
    sameSite: 'None',
    csrfToken: false,
    originCheck: false,
  };
  const user = { email: 'ada@shop.test', name: 'Ada' };
  const sessions = new Map<string, { csrf: string }>();
  const hits: Hit[] = [];

  const api = express.Router();
  api.use((req, res, next) => {
    const hit: Hit = {
      method: req.method,
      path: req.path,
      origin: req.get('origin') ?? null,
      site: req.get('sec-fetch-site') ?? null,
      signedIn: sessionOf(req) !== undefined,
      status: 0,
      handled: false,
    };
    hits.push(hit);
    res.locals.hit = hit;
    res.on('finish', () => {
      hit.status = res.statusCode;
    });
    next();
  });
  api.use((req, res, next) => cors(corsOptions[config.cors])(req, res, next));
  api.use(express.urlencoded({ extended: false }));
  api.use(express.json());

  function sessionOf(req: Request) {
    const sid = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.get('cookie') ?? '')?.[1];
    return sid ? sessions.get(sid) : undefined;
  }

  function signedIn(req: Request, res: Response, next: NextFunction) {
    const session = sessionOf(req);
    if (!session) {
      res.status(401).json({ error: 'not signed in' });
      return;
    }
    res.locals.session = session;
    next();
  }

  // #region originCheck
  // Refuse a state-changing request unless it comes from our own origin or the frontend's.
  // Sec-Fetch-Site covers browsers that send it; Origin covers the rest.
  function originCheck(req: Request, res: Response, next: NextFunction) {
    if (SAFE.has(req.method)) return next();
    const origin = req.get('origin');
    const fromUs = req.get('sec-fetch-site') === 'same-origin';
    if (fromUs || (origin !== undefined && FRONTEND_ORIGINS.includes(origin))) return next();
    res.status(403).json({ error: 'cross-site request refused' });
  }
  // #endregion originCheck

  // #region csrfToken
  // The synchronizer token: issued per session, required on every write.
  function csrfToken(req: Request, res: Response, next: NextFunction) {
    const sent = req.get('x-csrf-token') ?? req.body?._csrf;
    const expected: string = res.locals.session.csrf;
    if (typeof sent === 'string' && sent.length === expected.length) {
      if (crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(expected))) return next();
    }
    res.status(403).json({ error: 'missing or wrong CSRF token' });
  }
  // #endregion csrfToken

  api.get('/login', (_req, res) => {
    const sid = crypto.randomBytes(16).toString('hex');
    sessions.set(sid, { csrf: crypto.randomBytes(16).toString('hex') });
    const sameSite =
      config.sameSite === 'unset' ? undefined : (config.sameSite.toLowerCase() as 'none' | 'lax');
    res.cookie('sid', sid, { httpOnly: true, secure: true, sameSite, path: '/' });
    res.type('html').send('<!doctype html><title>signed in</title>signed in');
  });

  api.get('/me', signedIn, (_req, res) => {
    res.json(user);
  });

  api.get('/csrf', signedIn, (_req, res) => {
    res.json({ token: res.locals.session.csrf });
  });

  api.post(
    '/email',
    signedIn,
    (req, res, next) => (config.originCheck ? originCheck(req, res, next) : next()),
    (req, res, next) => (config.csrfToken ? csrfToken(req, res, next) : next()),
    (req, res) => {
      res.locals.hit.handled = true;
      if (typeof req.body?.email === 'string') user.email = req.body.email;
      res.json({ email: user.email });
    },
  );

  const page = (title: string) =>
    `<!doctype html><meta charset="utf-8"><title>${title}</title><body></body>`;
  const app = express();
  app.use((req, res, next) => {
    const host = req.hostname;
    if (host === 'api.shop.test') return api(req, res, next);
    if (host === 'app.shop.test') return void res.type('html').send(page('shop'));
    if (host === 'blog.shop.test')
      return void res.type('html').send(page('blog on a sibling subdomain'));
    if (host === 'evil.test' && req.path === '/steal')
      return void res.type('html').send(STEAL_PAGE);
    if (host === 'evil.test') return void res.type('html').send(page('evil.test'));
    res.status(404).end();
  });

  const { key, cert } = makeCert();
  const server = https.createServer({ key, cert }, app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    port,
    config,
    user,
    hits,
    /** Back to the starting state, with a new config. */
    reset(next: Partial<Config> = {}) {
      Object.assign(
        config,
        { cors: 'allowlist', sameSite: 'None', csrfToken: false, originCheck: false },
        next,
      );
      user.email = 'ada@shop.test';
      sessions.clear();
      hits.length = 0;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type Server = Awaited<ReturnType<typeof startServer>>;
