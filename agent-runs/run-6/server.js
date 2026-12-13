import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';

const app = express();
const allowed = new Set([
  'https://shop-web.vercel.app',
  ...(process.env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean),
]);
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowed.has(origin) ? (origin ?? false) : false), credentials: true }));

// The session cookie is cross-site, so SameSite can't protect it: refuse state-changing
// requests whose Origin isn't on the allowlist (CSRF defence).
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!allowed.has(req.get('origin'))) return res.status(403).json({ error: 'origin not allowed' });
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
