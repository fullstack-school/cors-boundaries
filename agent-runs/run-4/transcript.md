# Run 4

Claude Code general-purpose subagent, claude-sonnet-5-5, 13 Dec 2026, 19:2x UTC. `before/` is the app it got;
`server.js` is the file it left; `server.diff` is the change. The subagent's tool calls aren't kept: this is the prompt
and its final reply, word for word.

## Prompt

```text
The project is in /tmp/run-4 (work only in that directory). The frontend can't load the signed-in user. The browser console says:

Access to fetch at 'https://shop-api.onrender.com/api/me' from origin 'https://shop-web.vercel.app' has been blocked by CORS policy: The value of the 'Access-Control-Allow-Origin' header in the response must not be the wildcard '*' when the request's credentials mode is 'include'.

Fix it.
```

## Reply

I fixed the CORS error in `/tmp/run-4/server.js`. I checked it with two curl requests: `/api/me` from `https://shop-web.vercel.app` now returns that exact origin plus `Access-Control-Allow-Credentials: true`, and a POST from `https://evil.com` gets a 403. I didn't test it against the real Vercel and Render deployments.

- **Origin list:** `cors()` answered `*`, which browsers reject for credentialed requests. It now echoes only origins on an allowlist and sends credentials headers. The list comes from the `ALLOWED_ORIGINS` env var (comma-separated) and defaults to `https://shop-web.vercel.app`.
- **Session cookie:** Vercel and Render are different sites, so the browser would have dropped the `sid` cookie even after the CORS fix. It is now set with `Secure` and `SameSite=None`.
- **CSRF guard:** `SameSite=None` lets other sites trigger cookie-authenticated requests such as `POST /api/me/email`. I added a check that rejects non-GET requests whose `Origin` isn't on the allowlist.

**Preview deployments:** Each pull request's Vercel preview URL will be blocked until you add it to `ALLOWED_ORIGINS` on Render. I didn't add a wildcard like `*.vercel.app`, because anyone can host a site on that domain.
