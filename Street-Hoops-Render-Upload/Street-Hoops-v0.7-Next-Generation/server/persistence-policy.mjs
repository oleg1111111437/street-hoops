import path from 'node:path';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';

/** @param {string} root @param {string} candidate */
function contains(root, candidate) {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
  );
}

/** Linux mountinfo uses octal escapes in paths. @param {string} value */
function mountPath(value) {
  return value.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
}

/** @param {string} directory */
function canonicalDirectory(directory) {
  try {
    return realpathSync(directory);
  } catch {
    return path.resolve(directory);
  }
}

/**
 * Refuse a production database that is known to be ephemeral. This cannot prove
 * an operator's backup policy; Render's dedicated mount is checked separately.
 * @param {ReturnType<import('./config.mjs').readServerConfig>} config
 * @param {{platform?: string, readMounts?: () => string, temporaryRoots?: string[]}} [options]
 */
export function validateStorage(
  config,
  {
    platform = process.platform,
    readMounts = () => readFileSync('/proc/self/mountinfo', 'utf8'),
    temporaryRoots = [
      tmpdir(),
      ...(process.platform === 'win32' ? [] : ['/tmp', '/var/tmp', '/dev/shm']),
    ],
  } = {},
) {
  if (!['sqlite', 'turso'].includes(config.storage)) {
    throw Error('DATABASE_PROVIDER must be sqlite or turso.');
  }
  if (config.storage === 'turso') {
    if (!config.turso.url || !config.turso.authToken.trim())
      throw Error('Turso requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
    let remote;
    try {
      remote = new URL(config.turso.url);
    } catch {
      throw Error('TURSO_DATABASE_URL must be a secure Turso database URL.');
    }
    if (
      !['libsql:', 'https:'].includes(remote.protocol) ||
      !remote.hostname.endsWith('.turso.io') ||
      remote.port ||
      remote.username ||
      remote.password ||
      !['', '/'].includes(remote.pathname) ||
      remote.search ||
      remote.hash
    )
      throw Error('TURSO_DATABASE_URL must be a secure Turso database URL.');
  } else if (config.turso.url || config.turso.authToken) {
    throw Error('Turso credentials are set but DATABASE_PROVIDER is not turso.');
  }
  if (!config.production) return;
  validateProductionOrigin(config);
  // The remote primary confirms every write. No local SQLite fallback is allowed.
  if (config.storage === 'turso') return;
  if (!config.dbFile || config.dbFile === ':memory:' || !path.isAbsolute(config.dbFile)) {
    throw Error('Production requires an absolute DB_PATH on persistent storage.');
  }
  if (!config.persistentDataDir || !path.isAbsolute(config.persistentDataDir)) {
    throw Error(
      'Production requires PERSISTENT_DATA_DIR pointing to the existing persistent directory.',
    );
  }
  const root = realpathSync(config.persistentDataDir);
  if (root === path.parse(root).root || !lstatSync(root).isDirectory()) {
    throw Error('PERSISTENT_DATA_DIR must be a dedicated persistent directory.');
  }
  const parent = realpathSync(path.dirname(config.dbFile));
  if (!contains(root, parent)) throw Error('DB_PATH must be inside PERSISTENT_DATA_DIR.');
  try {
    const file = lstatSync(config.dbFile);
    if (!file.isFile() || file.isSymbolicLink())
      throw Error('DB_PATH must be a regular file, not a symlink.');
    if (!contains(root, realpathSync(config.dbFile)))
      throw Error('DB_PATH resolves outside persistent storage.');
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'))
      throw error;
  }
  if (config.onRender) {
    if (platform !== 'linux')
      throw Error('Render persistent storage verification requires Linux mount information.');
    const mounts = readMounts()
      .trim()
      .split('\n')
      .map((line) => {
        const [device, filesystem = ''] = line.split(' - ');
        return { directory: mountPath(device.split(' ')[4] || ''), type: filesystem.split(' ')[0] };
      });
    const mount = mounts.find((entry) => entry.directory === root);
    if (!mount || ['overlay', 'aufs', 'tmpfs', 'ramfs', ''].includes(mount.type)) {
      throw Error(
        'Render requires an attached persistent disk mounted exactly at PERSISTENT_DATA_DIR.',
      );
    }
  }
  if (
    !config.onRender &&
    temporaryRoots.some((directory) => contains(canonicalDirectory(directory), root))
  ) {
    throw Error('Production accounts cannot use an operating-system temporary directory.');
  }
}

/** @param {ReturnType<import('./config.mjs').readServerConfig>} config */
function validateProductionOrigin(config) {
  let origin;
  try {
    origin = new URL(config.publicOrigin);
  } catch {
    throw Error('Production requires PUBLIC_ORIGIN (or RENDER_EXTERNAL_URL).');
  }
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  ) {
    throw Error('Production PUBLIC_ORIGIN must be an HTTPS origin without a path or credentials.');
  }
  if (!config.secureCookies) throw Error('Production requires Secure cookies.');
}
