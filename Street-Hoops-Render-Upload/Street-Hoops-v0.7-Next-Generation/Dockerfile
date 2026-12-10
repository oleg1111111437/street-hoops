FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY build-offline.mjs ./
COPY public ./public
RUN npm run build:web

FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app
COPY --chown=node:node package.json server.mjs accounts.mjs ./
COPY --chown=node:node public ./public
COPY --from=build --chown=node:node /app/dist/web ./dist/web
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV HOST=0.0.0.0 PORT=8080 DB_PATH=/app/data/hoops.sqlite STREET_HOOPS_WEB_BUILD=1
VOLUME ["/app/data"]
EXPOSE 8080
CMD ["node","server.mjs"]
