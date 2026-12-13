import https from 'node:https';

/** A request from Node, the way curl or a script on a server makes it: no browser, so no CORS. */
export function nodeGet(port: number, path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
    (resolve, reject) => {
      const req = https.get(
        {
          host: '127.0.0.1',
          port,
          path,
          servername: 'api.shop.test',
          headers: { host: 'api.shop.test', ...headers },
          rejectUnauthorized: false,
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (c) => {
            body += c;
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
        },
      );
      req.on('error', reject);
    },
  );
}

// #region curlMe
/** Sign in, then ask for /me with a forged Origin: the server answers, and nothing checks the header. */
export async function curlMe(port: number) {
  const login = await nodeGet(port, '/login');
  const cookie = String(login.headers['set-cookie']).split(';')[0];
  return nodeGet(port, '/me', { cookie, origin: 'https://evil.test' });
}
// #endregion curlMe
