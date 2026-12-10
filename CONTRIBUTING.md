# Contributing to Street Hoops

Work in the application folder recorded in the root README. Use the exact
Node version in the app's `.nvmrc` and install the locked toolchain. From that
folder, run the quality gate used by GitHub Actions.

```sh
nvm use
npm ci
npm run check
npm run test:browser
```

The Chrome smoke test uses localhost and an in-memory SQLite database. Set
`CHROME_BIN` to an installed Chrome executable when its name differs from
`google-chrome`. `npm run check` checks formatting, lint, types and import
boundaries before running the tests and building both clients. The type
baseline records existing diagnostics. Resolve new diagnostics in the code and
remove obsolete baseline entries as they are fixed.

Require a green **Quality / quality** result and review before merging to
`main`. Apply this gate manually until it is configured as a required GitHub
check. A merge to `main` can trigger the Render deployment and needs the
project owner's release approval.

## Release verification

Run the following commands in the application folder of a clean checkout.

```sh
npm run release:manifest
npm run release:verify
```

`dist/release-manifest.json` records the commit, package version, SQLite schema
revision, protocol revision, Node version and SHA-256 hashes for the web and
offline artifacts. The combined build hash is derived from the sorted artifact
hashes. The manifest contains no build timestamp. For an exported artifact,
pass the independently verified commit as `SOURCE_COMMIT` and use the pinned
Node version.

For a local Docker release build, pass
`--build-arg SOURCE_COMMIT="$(git rev-parse HEAD)"` from the clean checkout.
Render supplies `RENDER_GIT_COMMIT`. Check the deployed `/health` response for
the expected commit and build hash. A developer image built without a source
commit still starts and exposes its build hash. The source commit remains
unavailable in that image's diagnostics.
