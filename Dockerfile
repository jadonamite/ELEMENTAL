# Game server image: shared rules, the chain client (holdings) + the Colyseus server. The browser client is hosted separately.
# deployments/ holds the contract addresses and item catalogue the server reads at start.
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
RUN npm run build --workspace @elemental/holdings && npm run build --workspace @elements/shared && npm run build --workspace @elements/server
ENV NODE_ENV=production HOST=0.0.0.0 ELEMENTS_DB_PATH=/data/elements-server.sqlite
EXPOSE 2567
CMD ["node", "server/dist/index.js"]
