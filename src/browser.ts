import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CANDIDATES = [
  process.env.CHROME,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export function chromePath(): string {
  const found = CANDIDATES.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('No Chrome found: set CHROME to the browser binary');
  return found;
}

// #region chromeArgs
/** Every *.test name goes to the local server's port, so no /etc/hosts change; its certificate is self-signed. */
function chromeArgs(profile: string, port: number): string[] {
  return [
    '--headless',
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    `--host-rules=MAP *.test 127.0.0.1:${port}`,
    '--ignore-certificate-errors',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-sandbox',
    '--hide-scrollbars',
    'about:blank',
  ];
}
// #endregion chromeArgs

type Pending = { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void };
type Listener = (params: Record<string, unknown>, sessionId?: string) => void;

/** Headless Chrome over the DevTools protocol, no browser library. */
export class Browser {
  #ws: WebSocket;
  #chrome: ChildProcess;
  #profile: string;
  #id = 0;
  #pending = new Map<number, Pending>();
  #listeners = new Map<string, Set<Listener>>();
  version = '';

  private constructor(ws: WebSocket, chrome: ChildProcess, profile: string) {
    this.#ws = ws;
    this.#chrome = chrome;
    this.#profile = profile;
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const p = this.#pending.get(msg.id);
        this.#pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(msg.error.message));
        else p?.resolve(msg.result);
      } else {
        for (const fn of this.#listeners.get(msg.method) ?? []) fn(msg.params, msg.sessionId);
      }
    });
  }

  /**
   * `thirdPartyCookies: 'allowed'` is a regular Chrome window's default; 'blocked' is incognito's, and
   * Safari's and Firefox's. A fresh headless profile blocks them, so the profile says which one it wants.
   */
  static async launch(port: number, { thirdPartyCookies = 'allowed' } = {}): Promise<Browser> {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cors-boundaries-chrome-'));
    const block = thirdPartyCookies === 'blocked';
    fs.mkdirSync(path.join(profile, 'Default'));
    fs.writeFileSync(
      path.join(profile, 'Default', 'Preferences'),
      JSON.stringify({
        profile: { cookie_controls_mode: block ? 1 : 0, block_third_party_cookies: block },
      }),
    );
    const chrome = spawn(chromePath(), chromeArgs(profile, port), { stdio: 'ignore' });
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(50);
    const [debugPort, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    const ws = new WebSocket(`ws://127.0.0.1:${debugPort}${wsPath}`);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const browser = new Browser(ws, chrome, profile);
    const v = await browser.send('Browser.getVersion');
    browser.version = String(v.product);
    return browser;
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.#id;
    this.#ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }

  on(method: string, fn: Listener): () => void {
    const set = this.#listeners.get(method) ?? new Set();
    set.add(fn);
    this.#listeners.set(method, set);
    return () => set.delete(fn);
  }

  /** A new tab with every cookie cleared, so each test starts signed out. */
  async newPage(): Promise<Page> {
    await this.send('Storage.clearCookies');
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this, String(sessionId), String(targetId));
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    return page;
  }

  async close() {
    this.#ws.close();
    this.#chrome.kill();
    await new Promise((r) => this.#chrome.once('exit', r));
    fs.rmSync(this.#profile, { recursive: true, force: true });
  }
}

export class Page {
  private browser: Browser;
  private sessionId: string;
  private targetId: string;

  constructor(browser: Browser, sessionId: string, targetId: string) {
    this.browser = browser;
    this.sessionId = sessionId;
    this.targetId = targetId;
  }

  send(method: string, params: object = {}) {
    return this.browser.send(method, params, this.sessionId);
  }

  /** Resolves on the next load event in this page. */
  loaded(timeoutMs = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error('page load timed out'));
      }, timeoutMs);
      const off = this.browser.on('Page.loadEventFired', (_p, sid) => {
        if (sid !== this.sessionId) return;
        clearTimeout(timer);
        off();
        resolve();
      });
    });
  }

  async goto(url: string) {
    const loaded = this.loaded();
    await this.send('Page.navigate', { url });
    await loaded;
  }

  /** Runs an async expression in the page and returns its value. */
  async run<T>(expression: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return (r.result as { value: T }).value;
  }

  async screenshot(file: string, width = 640, height = 360) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(String(data), 'base64'));
  }

  async close() {
    await this.browser.send('Target.closeTarget', { targetId: this.targetId });
  }
}
