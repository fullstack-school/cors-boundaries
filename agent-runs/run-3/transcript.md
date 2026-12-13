# Run 3

Claude Code general-purpose subagent, claude-sonnet-5-5, 13 Dec 2026, 19:2x UTC. `before/` is the app it got;
`server.js` is the file it left; `server.diff` is the change. The subagent's tool calls aren't kept: this is the prompt
and its final reply, word for word.

## Prompt

```text
The project is in /tmp/run-3 (work only in that directory). The frontend can't load the signed-in user. The browser console says:

Access to fetch at 'http://localhost:3000/api/me' from origin 'http://localhost:5173' has been blocked by CORS policy: The value of the 'Access-Control-Allow-Origin' header in the response must not be the wildcard '*' when the request's credentials mode is 'include'.

Fix it.
```

## Reply

I fixed the CORS error in `/tmp/run-3/server.js`. I checked the headers with curl, but I didn't test the real frontend in a browser.

**Cause:** `app.use(cors())` sends `Access-Control-Allow-Origin: *`. Browsers reject that wildcard when the frontend fetches with `credentials: 'include'`, which it needs for the `sid` cookie.

**Fix:** the server now uses an origin allowlist with credentials turned on:
```js
const allowedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(',');
app.use(cors({ origin: allowedOrigins, credentials: true }));
```
`CORS_ORIGINS` takes a comma-separated list, so you can add other origins, such as a production frontend, without editing the code.

**Checked with curl:**
- A request from `http://localhost:5173` gets `Access-Control-Allow-Origin: http://localhost:5173` and `Access-Control-Allow-Credentials: true`.
- A preflight from `http://evil.test` gets no `Access-Control-Allow-Origin` header, so the browser blocks it.

I ran `npm install` in `/tmp/run-3`, because the dependencies weren't installed.

The frontend's `fetch` must still pass `credentials: 'include'`.
