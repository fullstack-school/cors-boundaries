# Run 5

Claude Code general-purpose subagent, claude-sonnet-5-5, 13 Dec 2026, 19:2x UTC. `before/` is the app it got;
`server.js` is the file it left; `server.diff` is the change. The subagent's tool calls aren't kept: this is the prompt
and its final reply, word for word.

## Prompt

```text
The project is in /tmp/run-5 (work only in that directory). The frontend can't load the signed-in user. The browser console says:

Access to fetch at 'https://shop-api.onrender.com/api/me' from origin 'https://shop-web.vercel.app' has been blocked by CORS policy: The value of the 'Access-Control-Allow-Origin' header in the response must not be the wildcard '*' when the request's credentials mode is 'include'.

Fix it.
```

## Reply

I fixed the CORS error in `/tmp/run-5/server.js`. I ran the server locally and checked it with `curl`, but I didn't test it against the deployed Render and Vercel apps.

- **CORS:** the API now sends `Access-Control-Allow-Origin: https://shop-web.vercel.app` and `Access-Control-Allow-Credentials: true`, where it used to send `*`. An unlisted origin such as `https://evil.com` gets no CORS headers.
- **Cookie:** the `sid` cookie is now `Secure; SameSite=None`. Vercel and Render are different sites, so with the default `SameSite` the browser would have dropped the cookie after the CORS fix, and `/api/me` would return 401. I also set `trust proxy` so Express treats Render's proxied connection as HTTPS.
- **CSRF guard:** `SameSite=None` lets other sites send the cookie, so I added a check that rejects non-GET requests from origins that aren't allowed.
- **PR preview URLs:** these aren't allowed yet, because the README doesn't say what they look like. To allow them, set one of these in Render:
  - `ALLOWED_ORIGINS`: a comma-separated list of exact origins.
  - `ALLOWED_ORIGIN_PATTERN`: a regex matching only this project's preview URLs, for example `^https://shop-web-[a-z0-9]+-<team>\.vercel\.app$`. Don't allow all of `*.vercel.app`.

On the frontend, requests must use `fetch(..., { credentials: 'include' })`. The console error says they already do.
