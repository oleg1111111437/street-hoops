# Changelog

## Unreleased

- Established one maintained application directory and pinned the Node runtime.
- Added format, lint, JavaScript type and import boundary checks to the local
  quality gate and GitHub Actions.
- Replaced the manual offline bundler with reproducible web and single-file
  builds from the same import graph.
- Added release artifact verification and build metadata to diagnostics.
- Separated the shared simulation, client controllers, server services, and
  content catalogs within the existing application.
- Added transaction-backed match settlement and recovery for both Ranked modes
  and server-run solo modes.
- Added match-scoped input sequencing and structured match events to protocol
  v3. Kept the v2 adapter for legacy clients.
- Rechecked sessions immediately before protected HTTP writes and kept
  gameplay available when persistent browser storage is blocked.
