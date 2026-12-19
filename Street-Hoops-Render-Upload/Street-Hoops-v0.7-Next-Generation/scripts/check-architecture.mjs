import { readdirSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
// These shared modules still live beside the web entry point until their extraction.
const legacyShared = new Set(
  ['competitive', 'motion', 'performance', 'progress', 'simulation'].map(
    (name) => `public/${name}.js`,
  ),
);

/** @param {string} file */
function layer(file) {
  if (legacyShared.has(file) || /^(public\/)?shared\//.test(file)) return 'shared';
  if (/^(public|client)\//.test(file)) return 'client';
  return 'server';
}

/** @type {Map<string, string[]>} */
const graph = new Map(
  ['public', 'client', 'server', 'shared']
    .flatMap((directory) => {
      const start = path.join(root, directory);
      return ts.sys.directoryExists(start)
        ? readdirSync(start, { recursive: true, withFileTypes: true })
        : [];
    })
    .filter((entry) => entry.isFile() && /\.m?js$/.test(entry.name))
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'),
    )
    .concat(['server.mjs', 'accounts.mjs', 'package.json'])
    .sort()
    .map((file) => [file, []]),
);

/** @type {string[]} */
const errors = [];
for (const [file, edges] of graph) {
  const source = ts.createSourceFile(
    file,
    readFileSync(path.join(root, file), 'utf8'),
    ts.ScriptTarget.Latest,
  );
  /** @param {ts.Node} node */
  function inspect(node) {
    /** @type {ts.Node | undefined} */
    let target;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) target = node.moduleSpecifier;
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      target = node.arguments[0];
      if (!target || !ts.isStringLiteralLike(target)) {
        errors.push(`${file}: module specifiers must be static`);
      }
    }
    if (target && ts.isStringLiteralLike(target)) {
      const specifier = target.text;
      const owner = layer(file);
      if (specifier.startsWith('./') || specifier.startsWith('../')) {
        const dependency = path.posix.normalize(
          path.posix.join(path.posix.dirname(file), specifier),
        );
        if (!graph.has(dependency)) {
          errors.push(`${file}: unresolved application module ${specifier}`);
        } else {
          edges.push(dependency);
          const dependencyLayer = layer(dependency);
          if (dependencyLayer !== owner && dependencyLayer !== 'shared') {
            errors.push(`${file}: ${owner} cannot import ${dependencyLayer} (${dependency})`);
          }
        }
      } else if (
        !(owner === 'server' && isBuiltin(specifier)) &&
        !(file === 'server/accounts/passwords.mjs' && specifier === '@node-rs/argon2') &&
        !(file === 'server/accounts/turso-repository.mjs' && specifier === '@libsql/client/http') &&
        !(file === 'server/websocket.mjs' && specifier === 'ws') &&
        !(file === 'server/crazygames-auth.mjs' && specifier === 'jose')
      ) {
        errors.push(`${file}: ${owner} cannot import ${specifier}`);
      }
    }
    ts.forEachChild(node, inspect);
  }
  inspect(source);
}

/** @type {Set<string>} */
const visited = new Set();
/** @type {Set<string>} */
const visiting = new Set();

/** @param {string} file */
function visit(file) {
  if (visiting.has(file)) {
    const cycle = [...visiting];
    errors.push(`Dependency cycle: ${[...cycle.slice(cycle.indexOf(file)), file].join(' -> ')}`);
    return;
  }
  if (visited.has(file)) return;
  visiting.add(file);
  for (const dependency of graph.get(file) ?? []) visit(dependency);
  visiting.delete(file);
  visited.add(file);
}

for (const file of graph.keys()) visit(file);

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  const edges = Array.from(graph.values()).reduce(
    (sum, dependencies) => sum + dependencies.length,
    0,
  );
  console.log(`Architecture: ${graph.size} modules, ${edges} imports and no violations`);
}
