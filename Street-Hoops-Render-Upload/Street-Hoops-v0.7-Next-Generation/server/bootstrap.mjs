import http from 'node:http';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { Accounts } from '../accounts.mjs';
import { TursoAccountsRepository } from './accounts/turso-repository.mjs';
import { readServerConfig } from './config.mjs';
import { loadReleaseInfo } from './release-info.mjs';
import { createHttpRouter } from './http-router.mjs';
import { createAccountServices } from './account-services.mjs';
import { createGameService } from './game-service.mjs';
import { createMetrics } from './metrics.mjs';
import { createWebSocketTransport } from './websocket.mjs';
import { validateStorage } from './persistence-policy.mjs';
import { createRecoveryMailer } from './recovery-mailer.mjs';
import {
  createCrazyGamesVerifier,
  gamePixVerifier,
  gamePushVerifier,
  pokiVerifier,
} from './crazygames-auth.mjs';
import { playgamaSave } from './crazygames-auth.mjs';
import { validateCrazyGamesConfig, validatePortalOrigin } from './crazygames-config.mjs';

/** @param {string} file @param {ReturnType<typeof readServerConfig>} config */
function openAccounts(file, config) {
  if (config.storage === 'turso') return new Accounts(new TursoAccountsRepository(config.turso));
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  return new Accounts(file);
}

/**
 * @param {http.Server} server
 * @param {import('node:net').ListenOptions} options
 * @returns {Promise<import('node:net').AddressInfo | string | null>}
 */
function listen(server, options) {
  return new Promise((resolve, reject) => {
    /** @param {Error} error */
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(options, () => {
      server.off('error', onError);
      resolve(server.address());
    });
  });
}

/** @param {{config?: ReturnType<typeof readServerConfig>, open?: typeof openAccounts, report?: typeof console.log, sendRecovery?: ReturnType<typeof createRecoveryMailer>, verifyPartners?: Partial<Record<'gamepix'|'poki'|'gamepush',ReturnType<typeof gamePixVerifier>>>, verifyCrazyGames?: ReturnType<typeof createCrazyGamesVerifier>|null}} [options] */
export function createServer({
  config = readServerConfig(),
  open = openAccounts,
  report = console.log,
  sendRecovery = createRecoveryMailer(config),
  verifyPartners = {},
  verifyCrazyGames = config.crazyGames.gameId
    ? createCrazyGamesVerifier(config.crazyGames.gameId)
    : null,
} = {}) {
  /** @type {ReturnType<typeof openResources> | undefined} */
  let starting;
  /** @type {Promise<void> | undefined} */
  let stopping;
  /** @type {http.Server | undefined} */
  let server;
  /** @type {Accounts | undefined} */
  let accounts;
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  /** @type {ReturnType<typeof createGameService> | undefined} */
  let game;
  /** @type {ReturnType<typeof createWebSocketTransport> | undefined} */
  let transport;
  /** @type {ReturnType<typeof createMetrics> | undefined} */
  let metrics;
  let ready = false;
  /** @type {Set<import('node:net').Socket>} */
  const sockets = new Set();
  /** @type {Set<Promise<void>>} */
  const requests = new Set();

  async function closeResources() {
    ready = false;
    clearInterval(timer);
    let force;
    try {
      const activeServer = server;
      if (activeServer?.listening) {
        const closed = new Promise((resolve) => activeServer.close(resolve));
        force = setTimeout(() => {
          for (const socket of sockets) socket.destroy();
        }, config.shutdownGraceMs).unref();
        transport?.close();
        await game?.drain();
        await closed;
      }
      await Promise.allSettled(requests);
      await accounts?.flushRecovery();
      // An in-flight HTTP logout/password change can revoke a peer and stage a
      // result. Flush only after those requests and queued controls have drained.
      await game?.drain();
      const unsettled = await game?.flushSettlements();
      if (unsettled?.unconfirmed)
        report(
          JSON.stringify({ event: 'shutdown-unconfirmed-results', count: unsettled.unconfirmed }),
        );
    } finally {
      clearTimeout(force);
      const activeAccounts = accounts;
      accounts = undefined;
      timer = undefined;
      server = undefined;
      try {
        transport?.close();
        metrics?.stop();
      } finally {
        metrics = undefined;
        transport = undefined;
        game = undefined;
        await activeAccounts?.close();
      }
    }
  }

  async function openResources() {
    validateStorage(config);
    const crazyGamesEnabled = validateCrazyGamesConfig(config.crazyGames, config.production);
    const partners = new Map();
    if (config.playgamaOrigin) {
      validatePortalOrigin(config.playgamaOrigin, config.production, 'PLAYGAMA_CLIENT_ORIGIN');
      partners.set('playgama', { origin: config.playgamaOrigin, verify: playgamaSave });
    }
    for (const provider of /** @type {const} */ (['gamepix', 'poki', 'gamepush'])) {
      const { origin, credential } = config.partners[provider];
      if (!origin && !credential) continue;
      if (!origin || !credential) throw Error('Incomplete portal configuration for ' + provider);
      validatePortalOrigin(origin, config.production, provider.toUpperCase() + '_CLIENT_ORIGIN');
      const verify =
        verifyPartners[provider] ??
        (provider === 'gamepix'
          ? gamePixVerifier(credential)
          : provider === 'gamepush'
            ? gamePushVerifier(credential)
            : pokiVerifier(credential));
      partners.set(provider, { origin, verify });
    }
    const release = await loadReleaseInfo(config.builtWeb);
    accounts = open(config.dbFile, config);
    try {
      await accounts.ready;
      await accounts.rolloverSeason();
      await accounts.recoverResults();
      const accountServices = createAccountServices(accounts);
      game = createGameService(accountServices);
      const runningGame = game;
      metrics = createMetrics({
        sampleTraffic: () => transport?.sampleTraffic(),
        readCounts: () => ({ ...runningGame.counts(), httpSockets: sockets.size }),
        intervalMs: config.metricsIntervalMs,
        report,
      });
      const { route, expireAuthRate } = createHttpRouter({
        ...accountServices,
        countRooms: game.countRooms,
        ready: () => ready,
        observeAuth: metrics.observeAuth,
        revokeConnections: game.revokeConnections,
        release,
        base: config.base,
        webBase: config.webBase,
        secureCookies: config.secureCookies,
        publicOrigin: config.publicOrigin,
        storeRewards: config.storeRewards,
        rewardedProviders: config.rewardedProviders,
        partners,
        crazyGames:
          crazyGamesEnabled && verifyCrazyGames
            ? { origin: config.crazyGames.origin, verify: verifyCrazyGames }
            : null,
        sendRecovery: sendRecovery
          ? async (message) => {
              try {
                await sendRecovery(message);
              } catch {
                report(JSON.stringify({ event: 'recovery-delivery-failed' }));
                throw Error('Recovery delivery failed');
              }
            }
          : null,
      });
      server = http.createServer((req, res) => {
        const request = route(req, res)
          .catch(() => {
            res.destroy();
          })
          .finally(() => requests.delete(request));
        requests.add(request);
      });
      server.on('connection', (socket) => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      });
      transport = createWebSocketTransport(game, metrics, {
        publicOrigin: config.publicOrigin,
        playgamaOrigin: config.playgamaOrigin,
        gamepushOrigin: config.partners.gamepush.origin,
        gamepixOrigin: config.partners.gamepix.origin,
        pokiOrigin: config.partners.poki.origin,
        crazyGamesOrigin: crazyGamesEnabled ? config.crazyGames.origin : '',
      });
      server.on('upgrade', transport.upgrade);
      server.requestTimeout = 15000;
      server.headersTimeout = 10000;
      const address = await listen(server, { port: config.port, host: config.host });
      timer = game.startLoop(expireAuthRate, metrics.observeTick);
      ready = true;
      return address;
    } catch (error) {
      await closeResources();
      throw error;
    }
  }

  return {
    start() {
      if (stopping) return Promise.reject(Error('Server has been stopped'));
      starting ??= openResources();
      return starting;
    },
    stop() {
      stopping ??= (async () => {
        if (starting) await starting.catch(() => {});
        await closeResources();
      })();
      return stopping;
    },
  };
}

export async function startFromEnvironment() {
  const config = readServerConfig();
  const service = createServer({ config });
  await service.start();
  console.log(`Street Hoops running at http://localhost:${config.port}`);
  const stop = () => {
    void service.stop().catch(() => {
      console.error(JSON.stringify({ event: 'shutdown-error' }));
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return service;
}
