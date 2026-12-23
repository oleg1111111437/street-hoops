import { createHash } from 'node:crypto';
import { AccountError, AuthenticationBusy } from '../accounts.mjs';
import { StorageUnavailableError } from './accounts/storage-error.mjs';
import { readSessionCookie, sessionCookie } from './session-cookie.mjs';
import { acceptsOrigin } from './request-origin.mjs';
import { createStaticFiles } from './static-files.mjs';
import { issueVideo } from './accounts/store-rewards.mjs';
import { portalAccount } from './accounts/crazygames-profile.mjs';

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
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Expected a JSON object');
  return value;
}

/**
 * @param {{
 *   auth: ReturnType<typeof import('./account-services.mjs').createAccountServices>['auth'],
 *   economy: ReturnType<typeof import('./account-services.mjs').createAccountServices>['economy'],
 *   revokeConnections: (name: string, token?: string) => void,
 *   countRooms: () => number,
 *   ready: () => boolean,
 *   observeAuth: (ms: number) => void,
 *   release: Awaited<ReturnType<typeof import('./release-info.mjs').loadReleaseInfo>>,
 *   base: string,
 *   webBase: string,
 *   secureCookies?: boolean,
 *   publicOrigin?: string,
 *   sendRecovery?: ((message: {email: string, token: string}) => Promise<void>) | null,
 *   storeRewards?:boolean, rewardedProviders?:string[],
 *   partners?: Map<string,{origin:string, verify:(token:unknown)=>Promise<{userId:string,username:string,provider?:string}>}>
 *   crazyGames?: {origin: string, verify: (token: unknown) => Promise<{userId: string, username: string}>}|null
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
  secureCookies = false,
  publicOrigin = '',
  sendRecovery = null,
  storeRewards = false,
  rewardedProviders = [],
  partners = new Map(),
  crazyGames = null,
}) {
  /** @type {Map<string, {since: number, n: number}>} */
  const authRate = new Map();
  const staticFile = createStaticFiles(base, webBase);

  /** @param {number} now */
  function expireAuthRate(now) {
    for (const [key, rate] of authRate) if (now - rate.since > 60000) authRate.delete(key);
  }

  /** @param {Request} req */
  function rateLimit(req) {
    const key = req.socket.remoteAddress ?? '';
    const now = Date.now();
    let limit = authRate.get(key) || { since: now, n: 0 };
    if (now - limit.since > 60000) limit = { since: now, n: 0 };
    authRate.set(key, limit);
    if (++limit.n > 10)
      throw new AccountError('Too many login attempts. Please wait a minute.', 429);
  }

  /** @param {Request} req */
  function requireCookieOrigin(req) {
    if (
      !req.headers.origin ||
      !acceptsOrigin(req.headers.origin, req.headers.host, publicOrigin) ||
      req.headers['sec-fetch-site'] === 'cross-site' ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json'
    )
      throw new AccountError('Use this game website to submit account changes.', 403);
  }

  /** @param {Request} req @param {string|null} name */
  function requireExpectedAccount(req, name) {
    const expected = req.headers['x-account-name'];
    if (expected !== undefined && expected !== name)
      throw new AccountError(
        'The account changed in another tab. Reload the current account before continuing.',
        409,
        'ACCOUNT_CHANGED',
      );
  }

  /** @param {Request} req */
  function bearer(req) {
    return /^Bearer ([a-f0-9]{64})$/.exec(String(req.headers.authorization || ''))?.[1] || '';
  }

  /** @param {Awaited<ReturnType<typeof auth.accountSession>>} session */
  function envelope(session) {
    return {
      ...(session || { profile: null, account: null, expires: null }),
      capabilities: { recovery: sendRecovery !== null },
    };
  }

  /** @param {Response} res @param {Awaited<ReturnType<typeof auth.signIn>>} result */
  function signedIn(res, result) {
    res.setHeader(
      'Set-Cookie',
      sessionCookie(
        result.token,
        secureCookies,
        result.remember ? (result.expires - Date.now()) / 1000 : null,
      ),
    );
    json(
      res,
      200,
      envelope({ profile: result.profile, account: result.account, expires: result.expires }),
    );
  }

  /** @param {Request} req @param {Response} res @param {string} route */
  async function browserAccount(req, res, route) {
    const cookie = readSessionCookie(req.headers.cookie);
    if (route === '/api/account/session' && req.method === 'GET') {
      // A late GET response must never replace a newer login/logout cookie.
      json(res, 200, envelope(await auth.accountSession(cookie)));
      return;
    }
    if (req.method !== 'POST') {
      json(res, 404, { error: 'Unknown endpoint' });
      req.resume();
      return;
    }
    requireCookieOrigin(req);
    const intentionalAuth = [
      '/api/account/register',
      '/api/account/login',
      '/api/account/session/migrate',
      '/api/account/password/forgot',
      '/api/account/password/reset',
    ].includes(route);
    if (!intentionalAuth) requireExpectedAccount(req, await auth.accountFor(cookie));
    const securityWork = [
      '/api/account/register',
      '/api/account/login',
      '/api/account/email',
      '/api/account/password',
      '/api/account/password/forgot',
      '/api/account/password/reset',
    ].includes(route);
    if (securityWork) rateLimit(req);
    const b = await body(req);
    const startedAt = performance.now();
    try {
      if (!intentionalAuth) requireExpectedAccount(req, await auth.accountFor(cookie));
      if (route === '/api/account/register' || route === '/api/account/login') {
        const result =
          route === '/api/account/register'
            ? await auth.registerAccount(b.name, b.email, b.password, b.remember)
            : await auth.signIn(b.identifier, b.password, b.remember);
        const previous = await auth.accountFor(cookie);
        if (previous) {
          await auth.logout(cookie);
          revokeConnections(previous, cookie);
        }
        signedIn(res, result);
        return;
      }
      if (route === '/api/account/session/migrate') {
        const oldToken = bearer(req);
        const result = await auth.migrateSession(oldToken);
        revokeConnections(result.account.name, oldToken);
        signedIn(res, result);
        return;
      }
      if (route === '/api/account/password/forgot') {
        await auth.requestReset(b.email, sendRecovery);
        json(res, 200, {
          ok: true,
          message:
            'If an account exists and delivery is available, instructions will arrive. If not, try again later.',
        });
        return;
      }
      if (route === '/api/account/password/reset') {
        const name = await auth.resetPassword(b.token, b.newPassword);
        revokeConnections(name);
        res.setHeader('Set-Cookie', sessionCookie('', secureCookies, 0));
        json(res, 200, { ...envelope(null), ok: true });
        return;
      }
      if (route === '/api/account/logout') {
        const name = await auth.accountFor(cookie);
        await auth.logout(cookie);
        if (name) revokeConnections(name, cookie);
        res.setHeader('Set-Cookie', sessionCookie('', secureCookies, 0));
        json(res, 200, { ...envelope(null), ok: true });
        return;
      }
      const name = await auth.accountFor(cookie);
      if (!name) throw new AccountError('Sign in first.', 401);
      if (route === '/api/account/password') {
        const result = await auth.changePassword(cookie, b.currentPassword, b.newPassword);
        revokeConnections(name);
        signedIn(res, result);
        return;
      }
      if (route === '/api/account/email') {
        json(res, 200, envelope(await auth.changeEmail(cookie, b.currentPassword, b.email)));
        return;
      }
      if (route === '/api/account/settings') {
        await auth.withSession(cookie, name, () => economy.updateSettings(name, b.settings));
        json(res, 200, envelope(await auth.accountSession(cookie)));
        return;
      }
      json(res, 404, { error: 'Unknown endpoint' });
    } finally {
      if (securityWork) observeAuth(performance.now() - startedAt);
    }
  }

  /** @param {Request} req @param {Response} res @param {URL} url */
  async function api(req, res, url) {
    try {
      const provider = /^\/api\/(crazygames|gamepix|poki|gamepush|playgama)\//.exec(
        url.pathname,
      )?.[1];
      const platform = !!provider;
      const channel =
        provider === 'crazygames' ? crazyGames : provider ? partners.get(provider) : null;
      if (platform) {
        if (!channel || req.headers.origin !== channel.origin) {
          json(res, 403, { error: 'Platform origin not configured' });
          req.resume();
          return;
        }
        res.setHeader('Access-Control-Allow-Origin', channel.origin);
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
          res.writeHead(204).end();
          return;
        }
      } else if (!acceptsOrigin(req.headers.origin, req.headers.host, publicOrigin)) {
        json(res, 403, { error: 'Origin mismatch' });
        req.resume();
        return;
      }
      const method = req.method;
      const route = platform
        ? url.pathname.replace('/api/' + provider + '/', '/api/')
        : url.pathname;
      if (platform && channel && route === '/api/session' && method === 'POST') {
        rateLimit(req);
        const b = await body(req);
        const identity = await channel.verify(b.token);
        const result = await auth.signInCrazyGames({ ...identity, provider });
        json(res, 200, {
          ...envelope({
            profile: result.profile,
            account: result.account,
            expires: result.expires,
          }),
          token: result.token,
        });
        return;
      }
      if (
        platform &&
        ![
          '/api/profile',
          '/api/leaderboard',
          '/api/upgrade',
          '/api/build',
          '/api/story/choice',
          '/api/rewards',
          '/api/rewards/daily',
          '/api/rewards/start',
          '/api/rewards/video',
          '/api/buy',
          '/api/equip/remove',
          '/api/appearance',
          '/api/settings',
          '/api/logout',
        ].includes(route)
      ) {
        json(res, 404, { error: 'Unknown platform endpoint' });
        req.resume();
        return;
      }
      if (route.startsWith('/api/account/')) {
        await browserAccount(req, res, route);
        return;
      }
      const cookie = readSessionCookie(req.headers.cookie);
      const cookieAuth = !platform && req.headers.authorization === undefined;
      const token = cookieAuth ? cookie : bearer(req);
      let name = await auth.accountFor(token);
      if (platform && !portalAccount(name, provider)) name = null;
      if (route === '/api/leaderboard' && method === 'GET') {
        json(res, 200, {
          leaders: await economy.leaders(url.searchParams.get('mode') === '2' ? 2 : 1),
        });
        return;
      }
      if (['/api/register', '/api/login'].includes(route) && method === 'POST') {
        rateLimit(req);
        const b = await body(req);
        const startedAt = performance.now();
        try {
          const result = await auth.login(b.name, b.password, route === '/api/register');
          json(res, 200, { token: result.token, profile: result.profile });
        } finally {
          observeAuth(performance.now() - startedAt);
        }
        return;
      }
      if (cookieAuth) requireExpectedAccount(req, name);
      if (!name) {
        json(res, 401, { error: 'Sign in first' });
        req.resume();
        return;
      }
      const videoAllowed = !!provider && rewardedProviders.includes(provider);
      if (route === '/api/rewards' && method === 'GET') {
        json(res, 200, storeRewards ? await economy.rewards(name, videoAllowed) : null);
        return;
      }
      if (route === '/api/profile' && method === 'GET') {
        json(res, 200, await economy.profile(name));
        return;
      }
      if (method === 'POST') {
        if (!platform && !req.headers.authorization) requireCookieOrigin(req);
        const b = await body(req);
        // Reading the body can outlive the session's validity.
        name = await auth.accountFor(token);
        if (platform && !portalAccount(name, provider)) name = null;
        if (cookieAuth) requireExpectedAccount(req, name);
        if (!name) {
          json(res, 401, { error: 'Sign in first' });
          return;
        }
        if (storeRewards && route === '/api/rewards/daily') {
          json(
            res,
            200,
            await auth.withSession(token, name, (account) => economy.claimBonus(account, b.today)),
          );
          return;
        }
        if (storeRewards && videoAllowed && token) {
          const session = token;
          if (route === '/api/rewards/start') {
            json(
              res,
              200,
              await auth.withSession(session, name, async (account) => {
                const status = await economy.rewards(account, true);
                if (status.watched || b.today !== status.today)
                  throw Error('Reopen the store to check rewards.');
                return issueVideo(session);
              }),
            );
            return;
          }
          if (route === '/api/rewards/video') {
            json(
              res,
              200,
              await auth.withSession(session, name, (account) =>
                economy.claimBonus(account, b.today, session, b.ticket),
              ),
            );
            return;
          }
        }
        if (platform && route === '/api/settings') {
          await auth.withSession(token, name, (account) =>
            economy.updateSettings(account, b.settings),
          );
          json(res, 200, envelope(await auth.accountSession(token)));
          return;
        }
        if (route === '/api/upgrade') {
          json(
            res,
            200,
            await auth.withSession(token, name, (account) => economy.upgradePlayer(account, b.key)),
          );
          return;
        }
        if (route === '/api/build') {
          json(
            res,
            200,
            await auth.withSession(token, name, (account) => economy.setBuild(account, b.type)),
          );
          return;
        }
        if (route === '/api/story/choice') {
          json(
            res,
            200,
            await auth.withSession(token, name, (account) =>
              economy.chooseStory(account, b.index, b.choice),
            ),
          );
          return;
        }
        if (route === '/api/buy') {
          json(
            res,
            200,
            await auth.withSession(token, name, (account) => economy.purchase(account, b.id)),
          );
          return;
        }
        if (route === '/api/equip/remove') {
          json(
            res,
            200,
            await auth.withSession(token, name, (account) => economy.unequip(account, b.slot)),
          );
          return;
        }
        if (route === '/api/appearance') {
          json(
            res,
            200,
            await auth.withSession(token, name, (account) => economy.cosmetic(account, b)),
          );
          return;
        }
        if (route === '/api/logout') {
          await auth.logout(token);
          revokeConnections(name, token);
          if (!platform && !req.headers.authorization)
            res.setHeader('Set-Cookie', sessionCookie('', secureCookies, 0));
          json(res, 200, { ok: true });
          return;
        }
      }
      json(res, 404, { error: 'Unknown endpoint' });
    } catch (e) {
      req.resume();
      if (!res.headersSent && !res.destroyed)
        json(
          res,
          e instanceof AuthenticationBusy || e instanceof StorageUnavailableError
            ? 503
            : e instanceof AccountError
              ? e.status
              : 400,
          {
            error: String(e instanceof Error ? e.message : undefined).slice(0, 200),
            ...(e instanceof StorageUnavailableError
              ? { code: 'STORAGE_UNAVAILABLE' }
              : e instanceof AccountError && e.code
                ? { code: e.code }
                : {}),
          },
        );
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
    if (
      url.pathname.startsWith('/assets') &&
      !['/assets/athlete.js', '/assets/athlete-low.js'].includes(url.pathname)
    ) {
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
