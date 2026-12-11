import { readFile } from 'node:fs/promises';
import metadata from '../package.json' with { type: 'json' };
import { CURRENT_PROTOCOL } from '../public/shared/protocol.js';
import { ACCOUNTS_SCHEMA_VERSION } from './accounts/schema.mjs';

const { version } = metadata;

export const releaseManifest = new URL('../dist/release-manifest.json', import.meta.url);

export const releaseVersion = {
  version,
  schemaVersion: ACCOUNTS_SCHEMA_VERSION,
  protocolVersion: CURRENT_PROTOCOL,
};

/** @param {unknown} value */
export function isCommit(value) {
  return typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
}

/** @param {boolean} builtWeb */
export async function loadReleaseInfo(builtWeb) {
  const info = {
    ...releaseVersion,
    commit: /** @type {string | null} */ (null),
    buildHash: /** @type {string | null} */ (null),
  };
  if (!builtWeb) return info;
  let text;
  try {
    text = await readFile(releaseManifest, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return info;
    throw error;
  }
  const manifest = JSON.parse(text);
  if (
    manifest.version !== info.version ||
    manifest.schemaVersion !== info.schemaVersion ||
    manifest.protocolVersion !== info.protocolVersion ||
    !/^[0-9a-f]{64}$/.test(manifest.buildHash) ||
    (manifest.commit !== null && !isCommit(manifest.commit))
  ) {
    throw Error('Release manifest does not describe this application');
  }
  const runtimeCommit = process.env.RENDER_GIT_COMMIT;
  if (isCommit(runtimeCommit) && manifest.commit && manifest.commit !== runtimeCommit) {
    throw Error('Release manifest commit disagrees with the Render runtime');
  }
  return {
    ...info,
    commit: manifest.commit ?? (isCommit(runtimeCommit) ? runtimeCommit : null),
    buildHash: manifest.buildHash,
  };
}
