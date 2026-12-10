# ADR 002. Build toolchain

## Runtime

Use Node.js 22.24.0 for development, quality checks and Docker. `.nvmrc` records
the local version. The Dockerfile pins the official Alpine image by its
multi-platform digest. The minimum engine for the existing default SQLite
startup is 22.13.0. [Node.js SQLite documentation](https://nodejs.org/download/release/v22.13.0/docs/api/sqlite.html)

## Proposed bundler

Use esbuild 0.28.2 as an exact development dependency under the npm lockfile.
Bundle the existing browser entry point as ESM for the web and as an IIFE for
the single-file release. Both outputs follow imports from the same sources.
Inline the offline JavaScript and CSS so CPU and Practice open directly from
the file. The server still runs on Node and keeps its existing web and network
routes. [esbuild API](https://esbuild.github.io/api/)

Vite 8 also supports ESM, Node 22 and container builds. Its development server
and Rolldown/Oxc toolchain add capabilities that the existing Node server and
single browser entry point do not need. Producing the single-file release
would still require inlining the emitted assets. [Vite 8 release notes](https://vite.dev/blog/announcing-vite8)

Keep the current offline builder until the new pipeline passes parity. Verify
that a new imported module participates in both outputs, two clean builds are
byte-identical and the browser starts CPU and Practice with networking disabled.
Also check web asset URLs and cache behavior and start a production-like Docker
image. Installing the proposed dependency requires owner approval.
