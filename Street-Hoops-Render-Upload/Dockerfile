FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node package.json server.mjs accounts.mjs ./
COPY --chown=node:node public ./public
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV HOST=0.0.0.0 PORT=8080 DB_PATH=/app/data/hoops.sqlite
VOLUME ["/app/data"]
EXPOSE 8080
CMD ["node","server.mjs"]
