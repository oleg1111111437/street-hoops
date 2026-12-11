# Street Hoops

The maintained application lives in
[`Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation/`](Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation/).
Keep this directory for future releases and run the application commands from there.

```sh
cd Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation
npm test
HOST=127.0.0.1 DB_PATH=:memory: npm start
```

Use Node.js 22.13 or later with `node:sqlite`. For the Docker build, use the same
application directory as the build context and its `Dockerfile`.

The maintained app README covers local launch and build. The v0.5 snapshot
is available in Git history at `8ac23b4`.

Keep generated release artifacts in `dist/` and local account data in `data/`.
Keep credentials in local environment configuration. A move of the application
root requires a coordinated change to the Docker build and Render configuration.

See [CONTRIBUTING.md](CONTRIBUTING.md) for quality checks and release verification.
The [development guide](docs/development-guide.md) describes the workflow for
building Street Hoops with ChatGPT.
