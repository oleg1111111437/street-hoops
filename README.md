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

The enclosing `Street-Hoops-Render-Upload/` directory also contains an older v0.5
snapshot. The maintained app README covers the current local launch and build.

Keep generated release artifacts in `dist/` and local account data in `data/`.
Keep credentials in local environment configuration. A move of the application
root requires a coordinated change to the Docker build and Render configuration.
