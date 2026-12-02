import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect } from '../fixtures';
// @ts-expect-error: a CommonJS script; its browser probe is what this file exercises.
import init from '../scripts/init.js';

/**
 * Framework self-test for `npm run init --sso`: the browser probe that reads a sign-in it has
 * never seen. Offline: a stand-in application and a stand-in identity provider on two local
 * origins, shaped like the first real single sign-on the framework met (step 7a, EspoCRM with
 * Keycloak):
 *
 *   - the application keeps a HIDDEN username and password form beside its sign-in button (an
 *     admin fallback), which the probe must not take for the sign-in a visitor sees;
 *   - the button opens the provider in a POPUP window (or, on /r, redirects the page);
 *   - sign-in starts at "/", so "off the sign-in path" cannot be how "signed in" is judged;
 *   - on /u, the provider asks for the username first and the password on a second page.
 */
type Probe = (url: string, loginPath: string, opts: { sso: string }) => Promise<{ login: Record<string, unknown> }>;
const probe: Probe = init.probe;
const BUTTON = 'Sign in with Test IdP';
const RIGHT = 'correct-horse';

type Stand = { app: string; idp: string; close: () => Promise<void> };

async function listen(handler: http.RequestListener, host: string) {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  return { server, origin: `http://${host}:${(server.address() as AddressInfo).port}` };
}

/** The stand-ins echo query parameters into their pages, so they escape them, like a real server. */
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const html = (body: string) => `<!doctype html><html><head><title>Stand-in</title></head><body>${body}</body></html>`;

async function standIn(): Promise<Stand> {
  const origins = { app: '', idp: '' };
  const app = await listen((req, res) => {
    const url = new URL(req.url ?? '/', origins.app);
    const signedIn = /(^|;\s*)session=1/.test(req.headers.cookie ?? '');
    if (url.pathname === '/callback') {
      // Redirect flow: back to where sign-in started. Popup flow: reload the opener and close.
      const back = url.searchParams.get('back');
      res.writeHead(back ? 302 : 200, {
        'Set-Cookie': 'session=1; Path=/',
        ...(back ? { Location: back } : { 'Content-Type': 'text/html' }),
      });
      res.end(back ? '' : html('<script>window.opener.location.reload(); window.close();</script>'));
      return;
    }
    const popup = url.pathname !== '/r';
    const first = url.pathname === '/u' ? 'uf=1&' : '';
    const to = `${origins.idp}/auth?${first}${popup ? '' : `back=${encodeURIComponent(url.pathname)}&`}app=${encodeURIComponent(origins.app)}`;
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(
      html(
        signedIn
          ? '<h1>Home</h1>'
          : `<h1>Welcome</h1>
             <form style="display:none"><label for="u">Username</label><input id="u" autocomplete="username">
             <label for="p">Password</label><input id="p" type="password"><button>Log in</button></form>
             ${popup ? `<button onclick="window.open('${to}', 'idp')">${BUTTON}</button>` : `<a href="${to}">${BUTTON}</a>`}`,
      ),
    );
  }, '127.0.0.1');
  const idp = await listen((req, res) => {
    const url = new URL(req.url ?? '/', origins.idp);
    const query = esc(url.searchParams.toString());
    const form = (error = '') =>
      html(`<h1>Test IdP</h1>${error}<form method="post" action="/login?${query}">
        <label for="user">Username or email</label><input id="user" name="user" autocomplete="username">
        <label for="pass">Password</label><input id="pass" name="pass" type="password">
        <button type="submit">Sign In</button></form>`);
    // Username first: a page with the username and Next, then a page with the password.
    const usernamePage = () =>
      html(`<h1>Test IdP</h1><form method="post" action="/next?${query}">
        <label for="user">Username or email</label><input id="user" name="user" autocomplete="username">
        <button type="submit">Next</button></form>`);
    const passwordPage = () =>
      html(`<h1>Test IdP</h1><form method="post" action="/login?${query}">
        <label for="pass">Password</label><input id="pass" name="pass" type="password">
        <button type="submit">Sign In</button></form>`);
    if (url.pathname === '/next') {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(passwordPage());
      });
      return;
    }
    if (url.pathname === '/login') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const ok = new URLSearchParams(body).get('pass') === RIGHT;
        const back = url.searchParams.get('back');
        const callback = `${url.searchParams.get('app')}/callback${back ? `?back=${encodeURIComponent(back)}` : ''}`;
        res.writeHead(ok ? 302 : 200, ok ? { Location: callback } : { 'Content-Type': 'text/html' });
        res.end(ok ? '' : form('<p role="alert">Invalid username or password.</p>'));
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(url.searchParams.has('uf') ? usernamePage() : form());
  }, 'localhost');
  origins.app = app.origin;
  origins.idp = idp.origin;
  const close = () =>
    Promise.all([app, idp].map(({ server }) => new Promise<void>((r) => server.close(() => r())))).then(() => {});
  return { app: app.origin, idp: idp.origin, close };
}

async function withAccount<T>(password: string | undefined, run: () => Promise<T>): Promise<T> {
  const saved = { user: process.env.TEST_USER_EMAIL, pass: process.env.TEST_USER_PASSWORD };
  const set = (k: string, v: string | undefined) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
  set('TEST_USER_EMAIL', password === undefined ? undefined : 'trial.user');
  set('TEST_USER_PASSWORD', password);
  try {
    return await run();
  } finally {
    set('TEST_USER_EMAIL', saved.user);
    set('TEST_USER_PASSWORD', saved.pass);
  }
}

/** Each test gets its own stand-in pair, closed whatever happens: nothing shared between tests. */
async function withStandIn<T>(run: (stand: Stand) => Promise<T>): Promise<T> {
  const stand = await standIn();
  try {
    return await run(stand);
  } finally {
    await stand.close();
  }
}

test.describe('init --sso — the browser probe', () => {
  test('follows a popup to the provider and reads its form, not the hidden one beside the button', async () => {
    await withStandIn(async (stand) => {
      const { login } = await withAccount(undefined, () => probe(stand.app, '/', { sso: BUTTON }));
      expect(login).toMatchObject({
        popup: true,
        idpOrigin: stand.idp,
        sso: `getByRole('button', { name: '${BUTTON}', exact: true })`,
        username: "getByRole('textbox', { name: 'Username or email', exact: true })",
        password: "getByLabel('Password', { exact: true })",
        submit: "getByRole('button', { name: 'Sign In', exact: true })",
        unresolved: [],
      });
      expect(login.next).toBeUndefined();
    });
  });

  test('judges a popup sign-in on the application page: right password signed in, wrong one not', async () => {
    await withStandIn(async (stand) => {
      const right = await withAccount(RIGHT, () => probe(stand.app, '/', { sso: BUTTON }));
      const wrong = await withAccount('wrong', () => probe(stand.app, '/', { sso: BUTTON }));
      expect(right.login.signedIn).toBe(true);
      expect(wrong.login.signedIn).toBe(false);
    });
  });

  test('a redirect back to the path sign-in started on still counts as signed in', async () => {
    await withStandIn(async (stand) => {
      const right = await withAccount(RIGHT, () => probe(stand.app, '/r', { sso: BUTTON }));
      expect(right.login).toMatchObject({ idpOrigin: stand.idp, signedIn: true });
      expect(right.login.popup).toBeUndefined();
    });
  });

  test('a username-first provider: the password page is read with the account, and marked unseen without it', async () => {
    await withStandIn(async (stand) => {
      const seen = await withAccount(RIGHT, () => probe(stand.app, '/u', { sso: BUTTON }));
      expect(seen.login).toMatchObject({
        popup: true,
        username: "getByRole('textbox', { name: 'Username or email', exact: true })",
        next: "getByRole('button', { name: 'Next', exact: true })",
        password: "getByLabel('Password', { exact: true })",
        submit: "getByRole('button', { name: 'Sign In', exact: true })",
        signedIn: true,
      });
      const unseen = await withAccount(undefined, () => probe(stand.app, '/u', { sso: BUTTON }));
      expect(unseen.login).toMatchObject({
        next: "getByRole('button', { name: 'Next', exact: true })",
        passwordStep: { discovered: false },
      });
    });
  });
});
