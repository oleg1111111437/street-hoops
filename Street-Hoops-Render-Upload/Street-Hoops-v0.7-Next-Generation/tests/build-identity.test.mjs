import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import {
  buildLabel,
  comparePageAssets,
  compareServerBuild,
  normalizeBuildInfo,
  readServerBuild,
} from '../public/client/build-info.js';
import {
  extractBuildIdentity,
  resolveSourceIdentity,
  verifyBuildIdentities,
} from '../scripts/build-identity.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const commit = 'a'.repeat(40);
const nextCommit = 'b'.repeat(40);
const id = 'c'.repeat(64);
const build = normalizeBuildInfo({
  version: '0.7.0',
  target: 'web',
  commit,
  baseCommit: commit,
  id,
  sourceState: 'clean',
});

test('a modified checkout cannot borrow a release SHA, while a Docker checkout without Git can identify its source', () => {
  assert.deepEqual(resolveSourceIdentity({ head: commit, modified: true }), {
    commit: null,
    baseCommit: commit,
    sourceState: 'modified',
  });
  assert.throws(
    () => resolveSourceIdentity({ head: commit, modified: true, override: commit }),
    /clean checkout/,
  );
  assert.throws(
    () => resolveSourceIdentity({ head: commit, modified: false, override: nextCommit }),
    /matching clean/,
  );
  assert.deepEqual(resolveSourceIdentity({ head: null, modified: null, override: commit }), {
    commit,
    baseCommit: commit,
    sourceState: 'provided',
  });
  assert.throws(
    () => resolveSourceIdentity({ head: null, modified: null, override: 'main' }),
    /full Git/,
  );
});

test('unbuilt and modified clients are never labelled as clean releases', () => {
  assert.equal(buildLabel(normalizeBuildInfo(undefined)), 'SOURCE · UNBUILT');
  assert.equal(normalizeBuildInfo({ ...build, sourceState: 'modified' }).target, 'source');
  const local = normalizeBuildInfo({ ...build, commit: null, sourceState: 'modified' });
  assert.match(buildLabel(local), /LOCAL MODIFIED/);
  assert.equal(compareServerBuild(local, { status: 'available', commit }), 'unverified');
});

test('a cached executable identifies itself independently and detects mixed page assets or a changed server', () => {
  assert.equal(comparePageAssets(build, id, id), true);
  assert.equal(comparePageAssets(build, 'd'.repeat(64), id), false);
  assert.equal(comparePageAssets(build, id, null), false);
  assert.equal(compareServerBuild(build, { status: 'available', commit }), 'same-commit');
  assert.equal(
    compareServerBuild(build, { status: 'available', commit: nextCommit }),
    'different-commit',
  );
  assert.equal(
    build.commit,
    commit,
    'Reading the server must not replace the loaded client identity',
  );
});

test('offline build inspection makes no network request even when its HTML is served over HTTP', async () => {
  let requests = 0;
  const server = await readServerBuild({
    target: 'offline',
    protocol: 'https:',
    request: async () => {
      requests++;
      throw Error('Must not fetch');
    },
  });
  assert.equal(requests, 0);
  assert.equal(server.status, 'offline');
});

test('server version reads are anonymous, fresh, bounded and do not return unrelated response data', async () => {
  const server = await readServerBuild({
    target: 'web',
    protocol: 'https:',
    request: async (url, options) => {
      assert.equal(url, '/health');
      assert.equal(options?.credentials, 'omit');
      assert.equal(options?.cache, 'no-store');
      assert.ok(options?.signal);
      return new Response(
        JSON.stringify({
          ok: true,
          rooms: 99,
          release: { version: '0.7.0', commit, buildHash: id, ignored: 'not copied' },
        }),
      );
    },
  });
  assert.deepEqual(server, { status: 'available', version: '0.7.0', commit, buildHash: id });
  assert.deepEqual(
    await readServerBuild({ protocol: 'https:', request: async () => new Response('not json') }),
    { status: 'unavailable' },
  );
});

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'street-hoops-build-'));
  await Promise.all(
    ['public/client', 'scripts'].map((name) =>
      mkdir(path.join(directory, name), { recursive: true }),
    ),
  );
  await Promise.all([
    ...[
      'package.json',
      'tsconfig.json',
      'build-offline.mjs',
      'scripts/build-identity.mjs',
      'scripts/release.mjs',
      'public/client/build-info.js',
      'public/motion.js',
      'public/simulation.js',
    ].map((name) => cp(path.join(root, name), path.join(directory, name))),
    cp(path.join(root, 'server'), path.join(directory, 'server'), { recursive: true }),
    cp(path.join(root, 'public/shared'), path.join(directory, 'public/shared'), {
      recursive: true,
    }),
    symlink(path.join(root, 'node_modules'), path.join(directory, 'node_modules'), 'junction'),
  ]);
  await Promise.all([
    writeFile(
      path.join(directory, 'public/index.html'),
      '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><script type="module" src="game.js"></script></body></html>',
    ),
    writeFile(path.join(directory, 'public/style.css'), 'body { color: white; }'),
    writeFile(
      path.join(directory, 'public/game.js'),
      'import { CLIENT_BUILD } from "./client/build-info.js"; globalThis.observedBuild = CLIENT_BUILD;',
    ),
  ]);
  return directory;
}

/** @param {string} directory @param {string[]} args @param {string} [sourceCommit] */
function command(directory, args, sourceCommit = commit) {
  return execFileSync(process.execPath, args, {
    cwd: directory,
    encoding: 'utf8',
    env: { ...process.env, SOURCE_COMMIT: sourceCommit, RENDER_GIT_COMMIT: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** @param {string} directory */
async function artifacts(directory) {
  const [webScript, webHtml, webCss, offlineHtml] = await Promise.all(
    ['web/game.js', 'web/index.html', 'web/style.css', 'offline/Street-Hoops-Offline.html'].map(
      (name) => readFile(path.join(directory, 'dist', name), 'utf8'),
    ),
  );
  return { webScript, webHtml, webCss, offlineHtml, commit, version: '0.7.0' };
}

test('the real builder embeds executing web/offline identities and release verification rejects mixed assets', async (t) => {
  const directory = await fixture();
  t.after(() => rm(directory, { recursive: true, force: true }));
  command(directory, ['build-offline.mjs', 'web']);
  command(directory, ['build-offline.mjs', 'offline']);
  const files = await artifacts(directory);
  verifyBuildIdentities(files);
  const webContext =
    /** @type {{observedBuild?: import('../public/client/build-info.js').BuildInfo}} */ ({});
  runInNewContext(files.webScript, webContext, { timeout: 1000 });
  const offlineContext =
    /** @type {{observedBuild?: import('../public/client/build-info.js').BuildInfo}} */ ({});
  const offlineScript = files.offlineHtml.split('<script>')[1].split('</script>')[0];
  runInNewContext(offlineScript, offlineContext, { timeout: 1000 });
  assert.equal(webContext.observedBuild?.commit, commit);
  assert.equal(webContext.observedBuild?.target, 'web');
  assert.equal(offlineContext.observedBuild?.commit, commit);
  assert.equal(offlineContext.observedBuild?.target, 'offline');
  const firstId = extractBuildIdentity(files.webScript).id;
  assert.throws(
    () =>
      verifyBuildIdentities({
        ...files,
        webCss: files.webCss.replace(String(firstId), 'd'.repeat(64)),
      }),
    /CSS does not match/,
  );
  assert.throws(
    () =>
      verifyBuildIdentities({
        ...files,
        webHtml: files.webHtml.replace(String(firstId), 'd'.repeat(64)),
      }),
    /HTML does not match/,
  );
  assert.throws(() => verifyBuildIdentities({ ...files, commit: nextCommit }), /source commit/);
  command(directory, ['scripts/release.mjs', 'write', '--image']);
  command(directory, ['scripts/release.mjs', 'verify']);
  command(directory, ['build-offline.mjs', 'web']);
  assert.equal(
    extractBuildIdentity(await readFile(path.join(directory, 'dist/web/game.js'), 'utf8')).id,
    firstId,
    'Rebuild identity must be deterministic',
  );
  await assert.rejects(readFile(path.join(directory, 'dist/release-manifest.json')), {
    code: 'ENOENT',
  });
  await writeFile(
    path.join(directory, 'public/game.js'),
    'import { CLIENT_BUILD } from "./client/build-info.js"; globalThis.observedBuild = CLIENT_BUILD; globalThis.changed = true;',
  );
  command(directory, ['build-offline.mjs', 'web']);
  assert.notEqual(
    extractBuildIdentity(await readFile(path.join(directory, 'dist/web/game.js'), 'utf8')).id,
    firstId,
  );
});

test('a failed artifact write invalidates the old release manifest before publishing a partial build', async (t) => {
  const directory = await fixture();
  t.after(() => rm(directory, { recursive: true, force: true }));
  command(directory, ['build-offline.mjs', 'web']);
  command(directory, ['build-offline.mjs', 'offline']);
  command(directory, ['scripts/release.mjs', 'write', '--image']);
  const manifest = path.join(directory, 'dist/release-manifest.json');
  const originalManifest = await readFile(manifest, 'utf8');
  const originalGame = await readFile(path.join(directory, 'dist/web/game.js'), 'utf8');
  await writeFile(path.join(directory, 'public/game.js'), 'const invalid = ;');
  assert.throws(() => command(directory, ['build-offline.mjs', 'web']));
  assert.equal(
    await readFile(manifest, 'utf8'),
    originalManifest,
    'Compilation failure did not change artifacts',
  );
  assert.equal(await readFile(path.join(directory, 'dist/web/game.js'), 'utf8'), originalGame);
  await writeFile(path.join(directory, 'public/game.js'), 'globalThis.changed = true;');
  await rm(path.join(directory, 'dist/web/style.css'));
  await mkdir(path.join(directory, 'dist/web/style.css'));
  const failed = spawnSync(process.execPath, ['build-offline.mjs', 'web'], {
    cwd: directory,
    encoding: 'utf8',
    env: { ...process.env, SOURCE_COMMIT: commit, RENDER_GIT_COMMIT: '' },
  });
  assert.notEqual(failed.status, 0);
  await assert.rejects(readFile(manifest), { code: 'ENOENT' });
});

test('release verify cannot bypass a modified Git checkout by supplying the old clean artifact SHA', async (t) => {
  let repository;
  try {
    repository = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    t.skip('An archive checkout has no Git history for this source-verification scenario');
    return;
  }
  const directory = await fixture();
  t.after(() => rm(directory, { recursive: true, force: true }));
  const checkout = path.join(directory, 'git-fixture');
  // Reuse existing commit objects locally; this test creates no commits or remote writes.
  execFileSync('git', ['clone', '--shared', '--no-checkout', repository, checkout], {
    stdio: 'ignore',
  });
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: checkout,
    encoding: 'utf8',
  }).trim();
  command(directory, ['build-offline.mjs', 'web'], sourceCommit);
  command(directory, ['build-offline.mjs', 'offline'], sourceCommit);
  command(directory, ['scripts/release.mjs', 'write', '--image'], sourceCommit);
  command(directory, ['scripts/release.mjs', 'verify'], sourceCommit);
  await rename(path.join(checkout, '.git'), path.join(directory, '.git'));
  const rejected = spawnSync(process.execPath, ['scripts/release.mjs', 'verify'], {
    cwd: directory,
    encoding: 'utf8',
    env: { ...process.env, SOURCE_COMMIT: sourceCommit, RENDER_GIT_COMMIT: '' },
  });
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /matching clean checkout/);
});

test('platform preview is independently identified and never fetches the production health endpoint', async () => {
  const preview = normalizeBuildInfo({ ...build, target: 'crazygames-preview' });
  assert.equal(preview.target, 'crazygames-preview');
  assert.match(buildLabel(preview), /CRAZYGAMES-PREVIEW/);
  const server = await readServerBuild({
    target: preview.target,
    protocol: 'https:',
    request: async () => {
      assert.fail('Preview must not fetch health');
    },
  });
  assert.equal(server.status, 'offline');
});
