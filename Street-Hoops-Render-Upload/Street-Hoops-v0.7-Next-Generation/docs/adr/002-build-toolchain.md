# ADR 002. Build toolchain

## Runtime

Use Node.js 22.24.0 for development, quality checks and Docker. `.nvmrc` records
the local version. The Dockerfile pins the official Alpine image by its
multi-platform digest. The minimum engine for the existing default SQLite
startup is 22.13.0. [Node.js SQLite documentation](https://nodejs.org/download/release/v22.13.0/docs/api/sqlite.html)

## Bundler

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

The browser outputs are written to `dist/web` and `dist/offline`. Docker builds
the web output in a separate stage and copies it into the runtime image. The
Node runtime serves the web build and keeps the existing source routes available.
Run the local quality checks before releasing either artifact.
