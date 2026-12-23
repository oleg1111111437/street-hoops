import path from 'node:path';
import { fileURLToPath } from 'node:url';

const applicationRoot = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

export function readServerConfig(env = process.env) {
  const builtWeb = env.STREET_HOOPS_WEB_BUILD === '1';
  const base = path.join(applicationRoot, 'public');
  const onRender = env.RENDER === 'true';
  const production = env.NODE_ENV === 'production' || onRender;
  const publicOrigin = env.PUBLIC_ORIGIN || env.RENDER_EXTERNAL_URL || '';
  const storage = env.DATABASE_PROVIDER || (env.TURSO_DATABASE_URL ? 'turso' : 'sqlite');
  return {
    port: Number(env.PORT) || 8080,
    host: env.HOST || '0.0.0.0',
    dbFile: env.DB_PATH || path.join(applicationRoot, 'data', 'hoops.sqlite'),
    storage,
    turso: { url: env.TURSO_DATABASE_URL || '', authToken: env.TURSO_AUTH_TOKEN || '' },
    playgamaOrigin: env.PLAYGAMA_CLIENT_ORIGIN || '',
    storeRewards: env.STORE_REWARDS === '1',
    rewardedProviders: (env.REWARDED_AD_PROVIDERS || '')
      .split(',')
      .filter((x) => ['gamepush', 'playgama', 'crazygames'].includes(x)),
    partners: {
      gamepix: { origin: env.GAMEPIX_CLIENT_ORIGIN || '', credential: env.GAMEPIX_GAME_ID || '' },
      gamepush: {
        origin: env.GAMEPUSH_CLIENT_ORIGIN || '',
        credential: env.GAMEPUSH_SECRET_KEY || '',
      },
      poki: { origin: env.POKI_CLIENT_ORIGIN || '', credential: env.POKI_TEAM_API_KEY || '' },
    },
    crazyGames: {
      gameId: env.CRAZYGAMES_GAME_ID || '',
      origin: env.CRAZYGAMES_CLIENT_ORIGIN || '',
    },
    builtWeb,
    metricsIntervalMs: 30000,
    shutdownGraceMs: 1000,
    base,
    webBase: builtWeb ? path.join(applicationRoot, 'dist', 'web') : base,
    production,
    onRender,
    persistentDataDir: env.PERSISTENT_DATA_DIR || '',
    publicOrigin,
    secureCookies: production || publicOrigin.startsWith('https://'),
    recovery: { apiKey: env.RESEND_API_KEY || '', from: env.MAIL_FROM || '' },
  };
}
