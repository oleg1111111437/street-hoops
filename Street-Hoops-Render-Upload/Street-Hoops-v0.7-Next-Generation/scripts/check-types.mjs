import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const configPath = fileURLToPath(new URL('../tsconfig.json', import.meta.url));
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const project = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const program = ts.createProgram(project.fileNames, project.options);
const diagnostics = [
  ...(config.error ? [config.error] : []),
  ...project.errors,
  ...ts.getPreEmitDiagnostics(program),
];

const format = {
  getCanonicalFileName: (/** @type {string} */ name) => name,
  getCurrentDirectory: () => root,
  getNewLine: () => '\n',
};

/** @param {ts.Diagnostic} diagnostic */
function keyFor(diagnostic) {
  const { file, start, length, code, messageText } = diagnostic;
  if (!file || start === undefined || file.isDeclarationFile) return;
  const path = relative(root, file.fileName).replaceAll('\\', '/');
  const message = ts.flattenDiagnosticMessageText(messageText, '\n').replaceAll(root, '');
  const source = file.text.slice(start, start + (length ?? 0)).replace(/\s+/g, ' ');
  const hash = createHash('sha256').update(message).update('\0').update(source).digest('hex');
  return `${path}:TS${code}:${hash}`;
}

if (process.argv.includes('--list')) {
  /** @type {Record<string, number>} */
  const fingerprints = {};
  for (const diagnostic of diagnostics) {
    const key = keyFor(diagnostic);
    if (!key) throw Error(ts.formatDiagnostics([diagnostic], format));
    fingerprints[key] = (fingerprints[key] ?? 0) + 1;
  }
  console.log(JSON.stringify(Object.fromEntries(Object.entries(fingerprints).sort()), null, 2));
} else {
  /** @type {Record<string, number>} */
  const baseline = JSON.parse(
    readFileSync(new URL('../types-baseline.json', import.meta.url), 'utf8'),
  );
  const added = diagnostics.filter((diagnostic) => {
    const key = keyFor(diagnostic);
    return !key || (baseline[key] = (baseline[key] ?? 0) - 1) < 0;
  });
  const obsolete = Object.values(baseline).reduce(
    (count, remaining) => count + Math.max(0, remaining),
    0,
  );
  if (added.length) {
    console.error(ts.formatDiagnostics(added, format));
    process.exitCode = 1;
  }
  if (obsolete) {
    console.error(
      `${obsolete} obsolete TypeScript baseline entries. Compare against scripts/check-types.mjs --list and remove obsolete entries.`,
    );
    process.exitCode = 1;
  }
  console.log(
    `TypeScript: ${diagnostics.length - added.length} known diagnostics, ${added.length} new`,
  );
}
