# Game server image: shared rules, the chain client (holdings) + the Colyseus server. The browser client is hosted separately;
# its source is copied because the server bundles the world's shape (walls, ground, trunks) from the browser's town files.
# deployments/ holds the contract addresses and item catalogue the server reads at start.
# The game's SQLite file and the walk map's tiles live in /data: mount a persistent volume there, or the world resets on
# every deploy.
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
COPY contracts/holdings/package.json contracts/holdings/
RUN npm ci --workspace @elemental/holdings --workspace @elements/shared --workspace @elements/server --include-workspace-root --no-audit --no-fund
COPY contracts/holdings contracts/holdings
COPY deployments deployments
COPY shared shared
COPY server server
COPY client/tsconfig.json client/tsconfig.json
COPY client/src client/src
RUN npm run build --workspace @elemental/holdings && npm run build --workspace @elements/shared && npm run build --workspace @elements/server
# The robbers' walk map for Sindr's town, built ahead into the image so rooms load it from disk.
RUN npx tsx server/scripts/prebuild-nav.ts
RUN mkdir -p /data
# Tiles built on demand (anywhere past the town) are kept on the volume, so they survive deploys; the town's tiles are
# read from the image's store until then.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=2567 ELEMENTS_DB_PATH=/data/elements-server.sqlite ELEMENTS_NAV_CACHE=/data/nav-cache
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||2567)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/dist/index.js"]
