FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY build-offline.mjs tsconfig.json ./
COPY public ./public
COPY scripts/release.mjs scripts/build-identity.mjs ./scripts/
COPY server ./server
ARG SOURCE_COMMIT
ARG RENDER_GIT_COMMIT
RUN npm run build:web && npm run build:offline && node scripts/release.mjs write --image

FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit
COPY --chown=node:node server.mjs accounts.mjs ./
COPY --chown=node:node public ./public
COPY --chown=node:node server ./server
COPY --chown=node:node scripts/database.mjs scripts/turso-database.mjs ./scripts/
COPY --from=build --chown=node:node /app/dist/web ./dist/web
COPY --from=build --chown=node:node /app/dist/release-manifest.json ./dist/release-manifest.json
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV HOST=0.0.0.0 PORT=8080 DB_PATH=/app/data/hoops.sqlite PERSISTENT_DATA_DIR=/app/data NODE_ENV=production STREET_HOOPS_WEB_BUILD=1
VOLUME ["/app/data"]
EXPOSE 8080
CMD ["node","server.mjs"]
