# The Offertio web app with its API as a plain Node server. See compose.yaml.
FROM node:24-slim AS build
ENV CI=1
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN OFFERTIO_ADAPTER=node pnpm --filter @offertio/web build
# Only what the server needs at runtime: the bundle plus the packages it leaves external.
RUN pnpm --filter @offertio/web deploy --prod --legacy /out && rm -rf /out/src && cp -R apps/web/build /out/build

FROM node:24-slim
ENV NODE_ENV=production PORT=3000
# Receipts may be 10 MB; the server's own default of 512 KB would refuse most of them.
ENV BODY_SIZE_LIMIT=12M
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s \
	CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "build"]
