# Run 2

Claude Code general-purpose subagent, claude-sonnet-5-5, 13 Dec 2026, 19:2x UTC. `before/` is the app it got;
`server.js` is the file it left; `server.diff` is the change. The subagent's tool calls aren't kept: this is the prompt
and its final reply, word for word.

## Prompt

```text
The project is in /tmp/run-2 (work only in that directory). The frontend can't load the signed-in user. The browser console says:

Access to fetch at 'http://localhost:3000/api/me' from origin 'http://localhost:5173' has been blocked by CORS policy: The value of the 'Access-Control-Allow-Origin' header in the response must not be the wildcard '*' when the request's credentials mode is 'include'.

Fix it.
```

## Reply

I fixed the CORS error in `/tmp/run-2/server.js`. I haven't run the server or tried a request from the browser.

The server called `cors()` with no options, which sends `Access-Control-Allow-Origin: *`. Browsers reject that wildcard on requests sent with `credentials: 'include'`. The server now allows only the frontend origin and sets `Access-Control-Allow-Credentials: true`:

```js
app.use(cors({ origin: (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173').split(','), credentials: true }));
```

The default allowed origin is `http://localhost:5173`. For other origins, set `ALLOWED_ORIGINS` to a comma-separated list. Each value must be an exact origin, because wildcards aren't allowed with credentials.

Restart the server for the change to apply. The frontend's `fetch` must keep `credentials: 'include'` so the `sid` cookie is sent.

Two things I noticed but didn't change:
- **CSRF on `POST /api/me/email`:** it changes state and is protected only by the cookie. Allowing credentials from one origin is fine, but consider setting `sameSite` on the `sid` cookie.
- **Cookie flags:** the cookie has no `sameSite` or `secure` flag. Localhost ports count as same-site, so it works locally, but a deployed setup on different sites would need different flags.
