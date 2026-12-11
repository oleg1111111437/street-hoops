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

## Branches and deployment

Develop and test on `dev`. Release stable versions from `dev` to `main` after
review, a green **Quality / quality** result, and the project owner's release
approval. Apply the quality gate manually until GitHub requires the check.

The release procedure targets `main` for the live Render service. Verify the
linked branch, application root, and Auto-Deploy setting before a release. With
On Commit enabled, pushing the approved update to `main` starts the deployment.
The owner approves release and deployment settings. See the
[development guide](docs/development-guide.md) for the local patch workflow and
release steps.

## Release verification

Run the following commands in the application folder of a clean checkout.

```sh
npm run release:manifest
npm run release:verify
```

`dist/release-manifest.json` records the commit, package version, SQLite schema
revision, protocol revision, Node version and SHA-256 hashes for the web and
offline artifacts. The combined build hash is derived from the ordered list
of artifact paths and hashes. The manifest contains no build timestamp. For an
exported artifact, pass the independently verified commit as `SOURCE_COMMIT`
and use the pinned Node version.

For a local Docker release build, pass
`--build-arg SOURCE_COMMIT="$(git rev-parse HEAD)"` from the clean checkout.
Render supplies `RENDER_GIT_COMMIT`. Check the deployed `/health` response for
the expected commit and build hash. A developer image built without a source
commit still starts and exposes its build hash. The source commit remains
unavailable in that image's diagnostics. Verify the manifest in the checkout
with both builds. The final Docker image includes the web build and manifest.
