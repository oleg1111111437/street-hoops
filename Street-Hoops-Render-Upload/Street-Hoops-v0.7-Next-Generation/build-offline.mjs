import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import metadata from './package.json' with { type: 'json' };
import {
  createBuildIdentity,
  identifyScript,
  readSourceIdentity,
} from './scripts/build-identity.mjs';

const { version } = metadata;

const mode = process.argv[2] ?? 'offline';
if (
  mode !== 'portal-online' &&
  mode !== 'arcade' &&
  mode !== 'web' &&
  mode !== 'offline' &&
  mode !== 'crazygames-preview' &&
  mode !== 'crazygames-online'
)
  throw Error(`Unknown build target: ${mode}`);

const root = new URL('./', import.meta.url);
const source = new URL('public/', root);
const partner = mode === 'portal-online';
const arcade = mode === 'arcade' || partner;
const channels = new Map([
  ['local', ''],
  ['gamesnacks', ''],
  ['playgama', 'https://bridge.playgama.com/v2/stable/playgama-bridge.js'],
  ['poki', 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js'],
  ['gamepix', 'https://integration.gamepix.com/sdk/v3/gamepix.sdk.js'],
  ['yandex', '/sdk.js'],
]);
const channel = arcade ? process.argv[3] || 'local' : 'local';
if (partner && channel === 'gamepush') {
  const id = process.env.GAMEPUSH_PROJECT_ID || '',
    pub = process.env.GAMEPUSH_PUBLIC_TOKEN || '';
  if (!/^[0-9]{1,16}$/.test(id) || !/^[-_a-zA-Z0-9]{8,160}$/.test(pub))
    throw Error('Missing GamePush project ID or public token');
  channels.set(
    channel,
    'https://gamepush.com/sdk/game-score.js?projectId=' +
      id +
      '&publicToken=' +
      pub +
      '&callback=onGPInit',
  );
}
if (partner && !['poki', 'gamepix', 'gamepush', 'playgama'].includes(channel))
  throw Error('Unsupported online provider');
if (!channels.has(channel)) throw Error('Unknown arcade channel');
const output = new URL(`dist/${mode}/${arcade ? channel + '/' : ''}`, root);
const preview = mode === 'crazygames-preview';
const platform = mode === 'crazygames-online';
let backend = '';
if (platform || partner) {
  const selected = partner
    ? process.env.PORTAL_BACKEND_ORIGIN
    : process.env.CRAZYGAMES_BACKEND_ORIGIN;
  const url = new URL(selected || '');
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.origin !== selected || (!local && url.protocol !== 'https:'))
    throw Error(
      partner
        ? 'Set PORTAL_BACKEND_ORIGIN to an exact HTTPS origin.'
        : 'Set CRAZYGAMES_BACKEND_ORIGIN to an exact HTTPS origin.',
    );
  backend = url.origin;
}
const web = mode !== 'offline';
const [html, styles, result] = await Promise.all([
  readFile(new URL('index.html', source), 'utf8'),
  build({
    absWorkingDir: fileURLToPath(root),
    entryPoints: ['public/style.css'],
    bundle: true,
    write: false,
    minify: true,
    logLevel: 'silent',
  }),
  build({
    absWorkingDir: fileURLToPath(root),
    tsconfig: fileURLToPath(new URL('tsconfig.json', root)),
    entryPoints: arcade ? ['public/game.js', 'public/assets/athlete.js'] : ['public/game.js'],
    ...(arcade
      ? { outdir: 'dist/arcade-tmp', splitting: true, chunkNames: 'model', minify: true }
      : {}),
    bundle: true,
    write: false,
    format: web ? 'esm' : 'iife',
    platform: 'browser',
    charset: 'utf8',
    logLevel: 'silent',
  }),
]);

/**
 * @param {string} markup
 * @param {string} marker
 * @param {string} value
 */
function inline(markup, marker, value) {
  if (markup.split(marker).length !== 2) throw Error(`Expected one HTML entry: ${marker}`);
  return markup.replace(marker, () => value);
}

if (styles.outputFiles.length !== 1) throw Error('Expected one browser CSS entry');
const css = styles.outputFiles[0].text;
if (!arcade && result.outputFiles.length !== 1)
  throw Error('Expected one browser JavaScript entry');
const main = arcade
  ? result.outputFiles.find((f) => f.path.endsWith('/game.js'))
  : result.outputFiles[0];
if (!main) throw Error('Missing game entry');
const script = main.text;
const extras = result.outputFiles.filter((f) => f !== main && !f.path.endsWith('/athlete.js'));
const sdk = channels.get(channel);
const tags =
  (channel === 'gamepush'
    ? '<script>window.streetGPReady=new Promise(done=>{window.onGPInit=async gp=>{await gp.player.ready;window.streetGP=gp;done()}})</script>'
    : '') +
  (channel === 'gamepix' ? '<' + 'script>window.GamePixConfig={lifecycle:"manual"}</script>' : '') +
  (sdk ? `<script src="${sdk}"></script>` : '');

const template =
  channel === 'gamepush'
    ? inline(
        html,
        '<script type="module" src="game.js"></script>',
        `<script type="module">
await Promise.race([window.streetGPReady,new Promise(resolve=>setTimeout(resolve,8000))]);
await import('./game.js');
</script>`,
      )
    : channel === 'playgama'
      ? inline(
          html,
          '<script type="module" src="game.js"></script>',
          `<script type="module">
try {
 await Promise.race([window.bridge.initialize(),new Promise((_,reject)=>setTimeout(reject,8000))]);
 window.bridge.setGameLoadingProgress(0);
 window.streetBridgeReady=true;
 if(document.documentElement.dataset.provider==='playgama'){
 const keys=['sh_save_v1','sh_settings','sh_appearance'];
 const data=await Promise.race([window.bridge.storage.get(keys),new Promise((_,reject)=>setTimeout(reject,5000))]);
 if(Array.isArray(data)&&data.length===3) window.streetSave=data;
 }
} catch {}
await import('./game.js');
</script>`,
        )
      : html;
const entry = arcade
  ? inline(template, '</head>', tags + '</head>')
      .replace(
        '<html lang="en">',
        `<html lang="en" ${partner ? 'data-provider' : 'data-portal'}="${channel}">`,
      )
      .replace('Platform test build · local matches only', 'Arcade · 1v1 and free practice')
      .replace(
        'story, ranked basketball, and free practice',
        partner
          ? 'story, ranked basketball, and free practice'
          : '1v1 basketball and free practice',
      )
  : preview || platform
    ? inline(
        html,
        '<script type="module" src="game.js"></script>',
        '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>\n    <script type="module" src="game.js"></script>',
      )
    : html;
const versioned = inline(
  entry,
  '</head>',
  `<meta name="street-hoops-version" content="${version}">${(platform && process.env.CRAZYGAMES_FULL_LAUNCH === '1') || (partner && ['playgama', 'gamepush'].includes(channel) && process.env.PORTAL_ADS === channel) ? '<meta name="street-hoops-ads" content="full">' : ''}${platform || partner ? `<meta name="street-hoops-platform-backend" content="${backend}">` : ''}</head>`,
);
const identity = createBuildIdentity({
  target: mode,
  version,
  html: versioned,
  css,
  script: script + extras.map((f) => f.text).join(''),
  source: readSourceIdentity(fileURLToPath(root)),
});
const identifiedHtml = inline(
  versioned,
  '</head>',
  `<meta name="street-hoops-build" content="${identity.id}"></head>`,
);
const identifiedCss = css + `:root{--street-hoops-build-id:${identity.id}}`;
const identifiedScript = identifyScript(identity, script);
if (arcade) await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
if (channel === 'playgama') await writeFile(new URL('playgama-bridge-config.json', output), '{}');
for (const file of extras) {
  const filename = file.path.split('/').pop();
  if (!filename || !/^[-a-zA-Z0-9_]+[.]js$/.test(filename)) throw Error('Invalid chunk');
  await writeFile(new URL(filename, output), file.contents);
}
// Invalidate before any artifact is replaced: a partial build must never retain
// a previous release manifest that appears to describe the newly written files.
if (!preview && !platform && !arcade)
  await rm(new URL('dist/release-manifest.json', root), { force: true });

if (web) {
  await Promise.all([
    writeFile(new URL('index.html', output), identifiedHtml),
    writeFile(new URL('style.css', output), identifiedCss),
    writeFile(new URL('game.js', output), identifiedScript),
  ]);
} else {
  const withStyles = inline(
    identifiedHtml,
    '<link rel="stylesheet" href="style.css">',
    `<style>${identifiedCss}</style>`,
  );
  const offline = inline(
    withStyles,
    '<script type="module" src="game.js"></script>',
    `<script>${identifiedScript}</script>`,
  );
  await writeFile(new URL('Street-Hoops-Offline.html', output), offline);
}
if (preview || platform) {
  const size =
    Buffer.byteLength(identifiedHtml) +
    Buffer.byteLength(identifiedCss) +
    Buffer.byteLength(identifiedScript);
  if (size > 20_000_000) throw Error('Preview exceeds 20 MB mobile download budget');
  console.log(`Preview local payload: ${size} bytes (not a measured platform download)`);
}
console.log(`Built ${mode} in dist/${mode}`);
