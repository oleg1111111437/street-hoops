import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import metadata from './package.json' with { type: 'json' };

const { version } = metadata;

const mode = process.argv[2] ?? 'offline';
if (mode !== 'web' && mode !== 'offline') throw Error(`Unknown build target: ${mode}`);

const root = new URL('./', import.meta.url);
const source = new URL('public/', root);
const output = new URL(`dist/${mode}/`, root);
const web = mode === 'web';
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
    entryPoints: ['public/game.js'],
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
if (result.outputFiles.length !== 1) throw Error('Expected one browser JavaScript entry');
const script = result.outputFiles[0].text;
const versioned = inline(
  html,
  '</head>',
  `<meta name="street-hoops-version" content="${version}"></head>`,
);
await mkdir(output, { recursive: true });

if (web) {
  await Promise.all([
    writeFile(new URL('index.html', output), versioned),
    writeFile(new URL('style.css', output), css),
    writeFile(new URL('game.js', output), script),
  ]);
} else {
  const withStyles = inline(
    versioned,
    '<link rel="stylesheet" href="style.css">',
    `<style>${css}</style>`,
  );
  const offline = inline(
    withStyles,
    '<script type="module" src="game.js"></script>',
    `<script>${script}</script>`,
  );
  await writeFile(new URL('Street-Hoops-Offline.html', output), offline);
}
console.log(`Built ${mode} in dist/${mode}`);
