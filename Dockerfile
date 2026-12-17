FROM oven/bun:1.3 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build:docker

FROM oven/bun:1.3-slim
WORKDIR /app
COPY LICENSE.md ./
COPY config ./config
COPY migrations ./migrations
COPY --from=build /app/dist ./dist
# Owned by the unprivileged user, so a new volume mounted here is writable for it.
RUN mkdir /data && chown bun:bun /data
VOLUME /data
USER bun
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/data/ccc-planner.sqlite
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["bun", "-e", "fetch(`http://localhost:${process.env.PORT}/api/config`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["bun", "dist/server/index.js"]
