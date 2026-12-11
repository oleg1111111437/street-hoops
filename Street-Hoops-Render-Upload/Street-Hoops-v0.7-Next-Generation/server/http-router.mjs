import { createHash } from 'node:crypto';
import { AuthenticationBusy } from '../accounts.mjs';
import { acceptsOrigin } from './request-origin.mjs';
import { createStaticFiles } from './static-files.mjs';

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {import('node:http').ServerResponse} Response */

/** @param {Response} res @param {number} code @param {unknown} body */
function json(res, code, body) {
  res
    .writeHead(code, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    .end(JSON.stringify(body));
}
/** @param {Request} req */
async function body(req) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 16384) throw Error('Request too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

/**
 * @param {{
 *   auth: ReturnType<typeof import('./account-services.mjs').createAccountServices>['auth'],
 *   economy: ReturnType<typeof import('./account-services.mjs').createAccountServices>['economy'],
 *   revokeConnections: (name: string, token: string) => void,
 *   countRooms: () => number,
 *   ready: () => boolean,
 *   observeAuth: (ms: number) => void,
 *   release: Awaited<ReturnType<typeof import('./release-info.mjs').loadReleaseInfo>>,
 *   base: string,
 *   webBase: string
 * }} dependencies
 */
export function createHttpRouter({
  auth,
  economy,
  revokeConnections,
  countRooms,
  ready,
  observeAuth,
  release,
  base,
  webBase,
}) {
  /** @type {Map<string, {since: number, n: number}>} */
  const authRate = new Map();
  const staticFile = createStaticFiles(base, webBase);

  /** @param {number} now */
  function expireAuthRate(now) {
    for (const [key, rate] of authRate) if (now - rate.since > 60000) authRate.delete(key);
  }

  /** @param {Request} req @param {Response} res @param {URL} url */
  async function api(req, res, url) {
    try {
      if (!acceptsOrigin(req.headers.origin, req.headers.host)) {
        json(res, 403, { error: 'Origin mismatch' });
        req.resume();
        return;
      }
      const method = req.method;
      const route = url.pathname;
      const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
      let name = auth.accountFor(token);
      if (route === '/api/leaderboard' && method === 'GET') {
        json(res, 200, { leaders: economy.leaders(url.searchParams.get('mode') === '2' ? 2 : 1) });
        return;
      }
      if (['/api/register', '/api/login'].includes(route) && method === 'POST') {
        let key = req.socket.remoteAddress ?? '',
          now = Date.now(),
          limit = authRate.get(key) || { since: now, n: 0 };
        if (now - limit.since > 60000) limit = { since: now, n: 0 };
        authRate.set(key, limit);
        if (++limit.n > 10) {
          json(res, 429, { error: 'Too many login attempts' });
          req.resume();
          return;
        }
        let b = await body(req);
        const startedAt = performance.now();
        try {
          json(res, 200, await auth.login(b.name, b.password, route === '/api/register'));
        } finally {
          observeAuth(performance.now() - startedAt);
        }
        return;
      }
      if (!name) {
        json(res, 401, { error: 'Sign in first' });
        req.resume();
        return;
      }
      if (route === '/api/profile' && method === 'GET') {
        json(res, 200, economy.profile(name));
        return;
      }
      if (method === 'POST') {
        const b = await body(req);
        // Reading the body can outlive the session's validity.
        name = auth.accountFor(token);
        if (!name) {
          json(res, 401, { error: 'Sign in first' });
          return;
        }
        if (route === '/api/upgrade') {
          json(res, 200, economy.upgradePlayer(name, b.key));
          return;
        }
        if (route === '/api/build') {
          json(res, 200, economy.setBuild(name, b.type));
          return;
        }
        if (route === '/api/story/choice') {
          json(res, 200, economy.chooseStory(name, b.index, b.choice));
          return;
        }
        if (route === '/api/buy') {
          json(res, 200, economy.purchase(name, b.id));
          return;
        }
        if (route === '/api/equip/remove') {
          json(res, 200, economy.unequip(name, b.slot));
          return;
        }
        if (route === '/api/appearance') {
          json(res, 200, economy.cosmetic(name, b));
          return;
        }
        if (route === '/api/logout') {
          auth.logout(token);
          revokeConnections(name, token);
          json(res, 200, { ok: true });
          return;
        }
      }
      json(res, 404, { error: 'Unknown endpoint' });
    } catch (e) {
      if (!res.headersSent && !res.destroyed)
        json(res, e instanceof AuthenticationBusy ? 503 : 400, {
          error: String(e instanceof Error ? e.message : undefined).slice(0, 200),
        });
    }
  }
  /** @param {Request} req @param {Response} res */
  async function route(req, res) {
    let url;
    try {
      url = new URL(req.url ?? '', 'http://localhost');
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (url.pathname === '/ready') {
      const ok = ready();
      json(res, ok ? 200 : 503, { ok });
      return;
    }
    if (url.pathname === '/health') {
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, rooms: countRooms(), release }));
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      await api(req, res, url);
      return;
    }
    if (url.pathname.startsWith('/assets')) {
      json(res, 410, { error: 'Custom models removed' });
      req.resume();
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method ?? '')) {
      res.writeHead(405).end();
      return;
    }
    try {
      const file = await staticFile(url.pathname);
      if (!file) {
        res.writeHead(404).end('Not found');
        return;
      }
      const { data, type } = file;
      const etag = `"${createHash('sha256').update(data).digest('hex')}"`;
      const matches = req.headers['if-none-match']
        ?.split(',')
        .some((value) => ['*', etag, `W/${etag}`].includes(value.trim()));
      if (matches) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }).end();
        return;
      }
      res.writeHead(200, {
        ETag: etag,
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy':
          "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(500).end('Server error');
    }
  }

  return { route, expireAuthRate };
}
