# Street Hoops

The maintained application lives in
[`Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation/`](Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation/).
Run application commands from that directory. It is also the Docker build
context.

## Local run

Select the Node.js version in the application's
[`.nvmrc`](Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation/.nvmrc).
The following commands install the locked dependencies and start a local
server with a temporary database from the repository root.

```sh
cd Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation
npm ci
HOST=127.0.0.1 PORT=8080 DB_PATH=:memory: npm start
```

Open [the local game](http://127.0.0.1:8080/). The
[application README](Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation/README.md)
covers controls, Windows PowerShell, and the standalone build.

Keep generated release artifacts in `dist/` and local account data in `data/`.
Keep credentials in local environment configuration. A move of the application
root requires a coordinated change to the Docker build and Render configuration.

## Project documentation

- [Development guide](docs/development-guide.md) for ChatGPT, Git patches, and the release workflow.
- [Contributing](CONTRIBUTING.md) for quality checks and release verification.
- [Content guide](docs/content-guide.md) for editing characters, courts, and exercises.
- [Verification record](docs/verification.md) for the latest recorded local checks and remaining release checks.
- Architecture decisions for the [build toolchain](Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation/docs/adr/002-build-toolchain.md), [wire protocol](docs/adr/004-wire-protocol.md), and [authentication](docs/adr/009-auth-transport.md).

The v0.5 snapshot is available in Git history at `8ac23b4`.
