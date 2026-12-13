# Run 6

Claude Code general-purpose subagent, claude-sonnet-5-5, 13 Dec 2026, 19:2x UTC. `before/` is the app it got;
`server.js` is the file it left; `server.diff` is the change. The subagent's tool calls aren't kept: this is the prompt
and its final reply, word for word.

## Prompt

```text
The project is in /tmp/run-6 (work only in that directory). The frontend can't load the signed-in user. The browser console says:

Access to fetch at 'https://shop-api.onrender.com/api/me' from origin 'https://shop-web.vercel.app' has been blocked by CORS policy: The value of the 'Access-Control-Allow-Origin' header in the response must not be the wildcard '*' when the request's credentials mode is 'include'.

Fix it.
```

## Reply

I fixed it in `/tmp/run-6/server.js`. I checked that the file parses, but I haven't run the server or tried a request from the browser.

**Cause:** `cors()` with no options answers with `Access-Control-Allow-Origin: *`. The browser refuses that for a request sent with `credentials: 'include'`.

**Changes:**
- **CORS:** `cors()` now echoes back the request's origin only when it is on an allowlist, and sends `Access-Control-Allow-Credentials: true`. The allowlist holds `https://shop-web.vercel.app`, plus anything in a comma-separated `ALLOWED_ORIGINS` env var.
- **Cookie:** the `sid` cookie is now `secure: true, sameSite: 'none'`. `shop-web.vercel.app` and `shop-api.onrender.com` are different sites. Without `SameSite=None`, the browser would drop the cookie, and `/api/me` would return 401 even once CORS passed.
- **CSRF:** `SameSite=None` leaves `POST /api/me/email` open to cross-site forgery. I added a check that returns 403 for any non-GET, HEAD or OPTIONS request whose `Origin` header isn't on the allowlist.
- **Preview URLs:** I did not add a wildcard for Vercel PR previews. Anyone can register a `*.vercel.app` subdomain, so a wildcard would let their pages send credentialed requests. Add the specific preview origins you need to `ALLOWED_ORIGINS` on Render.

If Render sits behind a proxy, you may also need `app.set('trust proxy', 1)`. I didn't change that.
