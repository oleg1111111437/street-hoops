import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isCommit, releaseManifest, releaseVersion } from '../server/release-info.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = [
  'offline/Street-Hoops-Offline.html',
  'web/game.js',
  'web/index.html',
  'web/style.css',
];

/** @param {Buffer | string} bytes */
function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** @param {string | null} commit */
async function manifestFor(commit) {
  const files = Object.fromEntries(
    await Promise.all(
      artifacts.map(async (file) => [file, hash(await readFile(new URL(file, releaseManifest)))]),
    ),
  );
  return {
    commit,
    ...releaseVersion,
    node: process.version,
    buildHash: hash(JSON.stringify(files)),
    files,
  };
}

const override = process.env.SOURCE_COMMIT || process.env.RENDER_GIT_COMMIT;
if (override && !isCommit(override)) throw Error('Expected a full Git commit hash');
function checkoutCommit() {
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
  if (status) throw Error('Use a clean checkout for release artifacts');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  if (!isCommit(commit)) throw Error('Cannot identify the source commit');
  return commit;
}

const command = process.argv[2];
if (command === 'write') {
  const commit = override || (process.argv.includes('--image') ? null : checkoutCommit());
  const manifest = await manifestFor(commit);
  await writeFile(releaseManifest, JSON.stringify(manifest, null, 2) + '\n');
  console.log(
    `Release ${manifest.version} · ${manifest.commit ?? 'unidentified source'} · ${manifest.buildHash}`,
  );
} else if (command === 'verify') {
  const actual = JSON.parse(await readFile(releaseManifest, 'utf8'));
  if (!isCommit(actual.commit)) throw Error('Release manifest needs a full source commit');
  assert.equal(actual.commit, override || checkoutCommit(), 'Release manifest source commit');
  const expected = await manifestFor(actual.commit);
  assert.deepEqual(actual, expected, 'Release metadata or artifact hashes differ');
  console.log(`Verified ${artifacts.length} release files · ${expected.buildHash}`);
} else {
  throw Error('Expected write or verify');
}
