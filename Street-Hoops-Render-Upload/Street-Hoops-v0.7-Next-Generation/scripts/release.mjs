import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isCommit, releaseManifest, releaseVersion } from '../server/release-info.mjs';
import { readSourceIdentity, verifyBuildIdentities } from './build-identity.mjs';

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
  const contents = Object.fromEntries(
    await Promise.all(
      artifacts.map(async (file) => [file, await readFile(new URL(file, releaseManifest))]),
    ),
  );
  verifyBuildIdentities({
    webScript: contents['web/game.js'].toString('utf8'),
    webHtml: contents['web/index.html'].toString('utf8'),
    webCss: contents['web/style.css'].toString('utf8'),
    offlineHtml: contents['offline/Street-Hoops-Offline.html'].toString('utf8'),
    commit,
    version: releaseVersion.version,
  });
  const files = Object.fromEntries(artifacts.map((file) => [file, hash(contents[file])]));
  return {
    commit,
    ...releaseVersion,
    node: process.version,
    buildHash: hash(JSON.stringify(files)),
    files,
  };
}

/** @param {boolean} [unidentifiedImage] */
function releaseCommit(unidentifiedImage = false) {
  const source = readSourceIdentity(root);
  if (source.sourceState === 'modified') throw Error('Use a clean checkout for release artifacts');
  if (source.commit) return source.commit;
  if (unidentifiedImage) return null;
  throw Error('Cannot identify the source commit');
}

const command = process.argv[2];
if (command === 'write') {
  const commit = releaseCommit(process.argv.includes('--image'));
  const manifest = await manifestFor(commit);
  await writeFile(releaseManifest, JSON.stringify(manifest, null, 2) + '\n');
  console.log(
    `Release ${manifest.version} · ${manifest.commit ?? 'unidentified source'} · ${manifest.buildHash}`,
  );
} else if (command === 'verify') {
  const actual = JSON.parse(await readFile(releaseManifest, 'utf8'));
  if (!isCommit(actual.commit)) throw Error('Release manifest needs a full source commit');
  assert.equal(actual.commit, releaseCommit(), 'Release manifest source commit');
  const expected = await manifestFor(actual.commit);
  assert.deepEqual(actual, expected, 'Release metadata or artifact hashes differ');
  console.log(`Verified ${artifacts.length} release files · ${expected.buildHash}`);
} else {
  throw Error('Expected write or verify');
}
