/**
 * @typedef {{version: string | null, target: 'web' | 'offline' | 'arcade' |'portal-online' | 'crazygames-preview' | 'crazygames-online' | 'source',
 * commit: string | null, baseCommit: string | null, id: string | null,
 * sourceState: 'clean' | 'modified' | 'provided' | 'unidentified' | 'unbuilt'}} BuildInfo
 */
/** @type {Readonly<BuildInfo>} */
const unbuilt = Object.freeze({
  version: null,
  target: 'source',
  commit: null,
  baseCommit: null,
  id: null,
  sourceState: 'unbuilt',
});
/** @param {unknown} value */
const commitHash = (value) =>
  typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
/** @param {unknown} value */
const contentHash = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** @param {unknown} value @returns {Readonly<BuildInfo>} */
export function normalizeBuildInfo(value) {
  if (!value || typeof value !== 'object') return unbuilt;
  const b = /** @type {Record<string, unknown>} */ (value);
  if (
    typeof b.version !== 'string' ||
    !/^[0-9A-Za-z.+-]{1,64}$/.test(b.version) ||
    ![
      'web',
      'offline',
      'arcade',
      'portal-online',
      'crazygames-preview',
      'crazygames-online',
    ].includes(String(b.target)) ||
    !contentHash(b.id) ||
    !['clean', 'modified', 'provided', 'unidentified'].includes(String(b.sourceState)) ||
    !(b.commit === null || commitHash(b.commit)) ||
    !(b.baseCommit === null || commitHash(b.baseCommit)) ||
    (['clean', 'provided'].includes(String(b.sourceState)) && !commitHash(b.commit)) ||
    (['modified', 'unidentified'].includes(String(b.sourceState)) && b.commit !== null)
  )
    return unbuilt;
  return Object.freeze({
    version: b.version,
    target:
      /** @type {'web'|'offline'|'arcade'|'portal-online'|'crazygames-preview'|'crazygames-online'} */ (
        b.target
      ),
    commit: /** @type {string|null} */ (b.commit),
    baseCommit: /** @type {string|null} */ (b.baseCommit),
    id: /** @type {string} */ (b.id),
    sourceState: /** @type {BuildInfo['sourceState']} */ (b.sourceState),
  });
}

// The build header travels inside the actual executable JS, including offline HTML.
// Reading only HTML metadata or /health could misidentify an older cached client.
export const CLIENT_BUILD = normalizeBuildInfo(Reflect.get(globalThis, '__STREET_HOOPS_BUILD__'));

/** @param {Readonly<BuildInfo>} [build] */
export function buildLabel(build = CLIENT_BUILD) {
  if (build.target === 'source') return 'SOURCE · UNBUILT';
  const revision = build.commit?.slice(0, 12) ?? 'UNIDENTIFIED SOURCE';
  const state = build.sourceState === 'modified' ? 'LOCAL MODIFIED' : revision;
  return `${build.version} · ${build.target.toUpperCase()} · ${state} · ${build.id?.slice(0, 12)}`;
}

/** @param {Readonly<BuildInfo>} build @param {string|null} html @param {string|null} css */
export function comparePageAssets(build, html, css) {
  return build.id === null ? null : build.id === html && build.id === css;
}

export function readBuildDiagnostics() {
  const html =
    document.querySelector('meta[name=street-hoops-build]')?.getAttribute('content') ?? null;
  const css =
    getComputedStyle(document.documentElement).getPropertyValue('--street-hoops-build-id').trim() ||
    null;
  return {
    ...CLIENT_BUILD,
    pageAssets: { html, css, match: comparePageAssets(CLIENT_BUILD, html, css) },
  };
}

/** @typedef {{renderPath: string, renderer: string, resolution: number[], canvasCss: number[],
 * effectiveDpr: number[], dpr: number, quality: string, hardwareAccelerationNote?: string}} GraphicsInfo */
/** @param {GraphicsInfo} r */
export function graphicsLabel(r) {
  const pair = (/** @type {number[]} */ values) =>
    values.map((n) => (Number.isFinite(n) ? n.toFixed(2).replace(/\.00$/, '') : '—')).join(' × ');
  return `${r.renderPath} · ${r.quality.toUpperCase()}\nBuffer ${pair(r.resolution)} px · CSS ${pair(r.canvasCss)} px\nEffective DPR ${pair(r.effectiveDpr)} · device DPR ${r.dpr}\n${r.renderer}${r.hardwareAccelerationNote ? '\n' + r.hardwareAccelerationNote : ''}`;
}

/** @typedef {{status: 'offline'|'unavailable'|'available', version?: string,
 * commit?: string|null, buildHash?: string|null}} ServerBuild */
/** @param {{target?: BuildInfo['target'], protocol?: string, request?: typeof fetch}} [options]
 * @returns {Promise<ServerBuild>} */
export async function readServerBuild({
  target = CLIENT_BUILD.target,
  protocol = typeof location === 'undefined' ? '' : location.protocol,
  request = fetch,
} = {}) {
  if (
    target === 'offline' ||
    target === 'arcade' ||
    target === 'portal-online' ||
    target === 'crazygames-preview' ||
    target === 'crazygames-online' ||
    !['http:', 'https:'].includes(protocol)
  )
    return { status: 'offline' };
  try {
    const response = await request('/health', {
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { status: 'unavailable' };
    const body = await response.json();
    const release = body?.release;
    if (
      body?.ok !== true ||
      !release ||
      typeof release.version !== 'string' ||
      !/^[0-9A-Za-z.+-]{1,64}$/.test(release.version) ||
      !(release.commit === null || commitHash(release.commit)) ||
      !(release.buildHash === null || contentHash(release.buildHash))
    )
      return { status: 'unavailable' };
    return {
      status: 'available',
      version: release.version,
      commit: release.commit,
      buildHash: release.buildHash,
    };
  } catch {
    return { status: 'unavailable' };
  }
}

/** @param {Readonly<BuildInfo>} build @param {ServerBuild} server */
export function compareServerBuild(build, server) {
  if (server.status !== 'available') return server.status;
  if (!build.commit || !server.commit) return 'unverified';
  return build.commit === server.commit ? 'same-commit' : 'different-commit';
}
