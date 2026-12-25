FROM oven/bun:1.4-slim AS base
WORKDIR /app

# --- Dependencies ---
FROM base AS deps
COPY package.json bun.lock ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN bun install --frozen-lockfile

# --- Build client ---
FROM deps AS build-client
COPY shared/ shared/
COPY client/ client/
COPY tsconfig.base.json ./
RUN bun run build

# --- Production ---
FROM base AS production
ENV NODE_ENV=production

COPY package.json bun.lock ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
# Without the copy of Claude Code (300 MB), which is only for chatting
RUN bun install --frozen-lockfile --production --filter server --filter shared \
  && rm -rf node_modules/@anthropic-ai/claude-agent-sdk-* ~/.bun/install/cache

COPY shared/ shared/
COPY server/src/ server/src/
COPY server/drizzle/ server/drizzle/
COPY --from=build-client /app/client/dist client/dist

EXPOSE 3001

# Migrations are applied when the database is opened
WORKDIR /app/server
CMD ["sh", "-c", "bun src/cli/seed.ts && exec bun src/index.ts"]
