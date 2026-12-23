import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isCommit } from '../server/release-info.mjs';
import { normalizeBuildInfo } from '../public/client/build-info.js';

const prefix = '/* STREET_HOOPS_BUILD */globalThis.__STREET_HOOPS_BUILD__=Object.freeze(';
const suffix = ');\n';

/** @param {{head: string|null, modified: boolean|null, override?: string}} input */
export function resolveSourceIdentity({ head, modified, override }) {
  if (override && !isCommit(override)) throw Error('Expected a full Git commit hash');
  if (head && !isCommit(head)) throw Error('Cannot identify the source commit');
  if (override && head && (override !== head || modified))
    throw Error('Source commit override requires the matching clean checkout');
  if (head)
    return {
      commit: modified ? null : head,
      baseCommit: head,
      sourceState: modified ? 'modified' : 'clean',
    };
  if (override) return { commit: override, baseCommit: override, sourceState: 'provided' };
  return { commit: null, baseCommit: null, sourceState: 'unidentified' };
}

/** @param {string} root @param {NodeJS.ProcessEnv} [env] */
export function readSourceIdentity(root, env = process.env) {
  let head = null;
  let modified = null;
  try {
    head = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    modified = !!execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (error) {
    if (head) throw error;
  }
  return resolveSourceIdentity({
    head,
    modified,
    override: env.SOURCE_COMMIT || env.RENDER_GIT_COMMIT,
  });
}

/** @param {{target: 'web'|'offline'|'arcade'|'portal-online'|'crazygames-preview'|'crazygames-online', version: string, html: string, css: string, script: string,
 * source: ReturnType<typeof resolveSourceIdentity>}} input */
export function createBuildIdentity({ target, version, html, css, script, source }) {
  // Hash the compiled payload before inserting its identity, avoiding a self-hash loop.
  // The release manifest still holds SHA-256 of the final, complete artifact bytes.
  const id = createHash('sha256')
    .update(JSON.stringify([target, version, html, css, script]))
    .digest('hex');
  const identity = normalizeBuildInfo({ version, target, ...source, id });
  if (identity.target !== target) throw Error('Invalid client build identity');
  return identity;
}

/** @param {import('../public/client/build-info.js').BuildInfo} identity @param {string} script */
export function identifyScript(identity, script) {
  return prefix + JSON.stringify(identity) + suffix + script;
}

/** @param {string} source */
export function extractBuildIdentity(source) {
  const start = source.indexOf(prefix);
  if (start < 0 || source.indexOf(prefix, start + prefix.length) >= 0)
    throw Error('Expected one executable build identity');
  const end = source.indexOf(suffix, start + prefix.length);
  if (end < 0) throw Error('Incomplete executable build identity');
  const identity = normalizeBuildInfo(JSON.parse(source.slice(start + prefix.length, end)));
  if (identity.target === 'source') throw Error('Invalid executable build identity');
  return identity;
}

/** @param {{webScript: string, webHtml: string, webCss: string, offlineHtml: string,
 * commit: string|null, version: string}} input */
export function verifyBuildIdentities({
  webScript,
  webHtml,
  webCss,
  offlineHtml,
  commit,
  version,
}) {
  const web = extractBuildIdentity(webScript);
  const offline = extractBuildIdentity(offlineHtml);
  for (const [target, identity] of /** @type {const} */ ([
    ['web', web],
    ['offline', offline],
  ])) {
    assert.equal(identity.target, target, 'Client build target');
    assert.equal(identity.version, version, 'Client build version');
    assert.equal(identity.commit, commit, 'Client build source commit');
    assert.ok(identity.sourceState !== 'modified', 'Release cannot contain modified local source');
  }
  const htmlTag = (/** @type {string|null} */ id) =>
    `<meta name="street-hoops-build" content="${id}">`;
  const cssTag = (/** @type {string|null} */ id) => `:root{--street-hoops-build-id:${id}}`;
  assert.ok(webHtml.includes(htmlTag(web.id)), 'HTML does not match the loaded web client');
  assert.ok(webCss.endsWith(cssTag(web.id)), 'CSS does not match the loaded web client');
  assert.ok(offlineHtml.includes(htmlTag(offline.id)), 'Offline HTML build identity');
  assert.ok(offlineHtml.includes(cssTag(offline.id)), 'Offline CSS build identity');
}
