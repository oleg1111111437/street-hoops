import path from 'node:path';
import { fileURLToPath } from 'node:url';

const applicationRoot = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

export function readServerConfig(env = process.env) {
  const builtWeb = env.STREET_HOOPS_WEB_BUILD === '1';
  const base = path.join(applicationRoot, 'public');
  return {
    port: Number(env.PORT) || 8080,
    host: env.HOST || '0.0.0.0',
    dbFile: env.DB_PATH || path.join(applicationRoot, 'data', 'hoops.sqlite'),
    builtWeb,
    metricsIntervalMs: 30000,
    shutdownGraceMs: 1000,
    base,
    webBase: builtWeb ? path.join(applicationRoot, 'dist', 'web') : base,
  };
}
