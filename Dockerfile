# The server, on Alpine, without root. Build and run: see README.md.
FROM node:24.24.0-alpine AS packages
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && pnpm install --prod --frozen-lockfile

FROM node:24.24.0-alpine
WORKDIR /app
# Inside the container, listen on all addresses: Docker's port mapping decides who can reach it.
ENV NODE_ENV=production LISTEN_HOST=0.0.0.0 REPLAY_DB_PATH=/data/replay.db
COPY --from=packages /app/node_modules ./node_modules
COPY package.json LICENSE ./
COPY src ./src
COPY vendor ./vendor
# The record of used payments must outlive the container: mount a volume on /data.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8080
HEALTHCHECK CMD wget -qO- "http://127.0.0.1:${PORT:-8080}/health" || exit 1
CMD ["node", "src/server.mjs"]
