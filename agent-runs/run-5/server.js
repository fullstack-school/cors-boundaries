import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';

const app = express();
app.set('trust proxy', 1); // Render terminates TLS
// Credentialed CORS needs an exact origin, not '*'. Production is fixed; previews come from
// ALLOWED_ORIGIN_PATTERN (a regex for this project's preview URLs only, never all of *.vercel.app).
const allowed = new Set(['https://shop-web.vercel.app', ...(process.env.ALLOWED_ORIGINS?.split(',') ?? [])]);
const previewPattern = process.env.ALLOWED_ORIGIN_PATTERN ? new RegExp(process.env.ALLOWED_ORIGIN_PATTERN) : null;
const originOk = (o) => allowed.has(o) || (previewPattern?.test(o) ?? false);

app.use(cors({ origin: (o, cb) => cb(null, !o || originOk(o) ? (o ?? false) : false), credentials: true }));

// The cookie is SameSite=None (cross-site frontend), so reject state-changing requests from other origins.
app.use((req, res, next) => {
  const o = req.get('origin');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && o && !originOk(o)) return res.status(403).json({ error: 'origin not allowed' });
  next();
});
app.use(express.json());
app.use(cookieParser());

const users = new Map([['ada@example.com', { email: 'ada@example.com', password: 'correct horse', name: 'Ada' }]]);
const sessions = new Map();

app.post('/api/login', (req, res) => {
  const user = users.get(req.body?.email);
  if (!user || user.password !== req.body?.password) return res.status(401).json({ error: 'bad credentials' });
  const sid = crypto.randomBytes(24).toString('hex');
  sessions.set(sid, user.email);
  res.cookie('sid', sid, { httpOnly: true, secure: true, sameSite: 'none' });
  res.json({ ok: true });
});

function auth(req, res, next) {
  const email = sessions.get(req.cookies.sid);
  if (!email) return res.status(401).json({ error: 'not signed in' });
  req.user = users.get(email);
  next();
}

app.get('/api/me', auth, (req, res) => res.json({ email: req.user.email, name: req.user.name }));

app.post('/api/me/email', auth, (req, res) => {
  users.delete(req.user.email);
  req.user.email = req.body.email;
  users.set(req.user.email, req.user);
  res.json({ ok: true });
});

app.listen(process.env.PORT ?? 3000);
