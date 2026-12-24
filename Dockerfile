FROM oven/bun:1.4-slim AS base
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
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

# --- Generate Prisma client ---
FROM deps AS build-server
COPY server/ server/
COPY tsconfig.base.json ./
RUN cd server && bunx prisma generate

# --- Production ---
FROM base AS production
ENV NODE_ENV=production

COPY package.json bun.lock ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN bun install --frozen-lockfile --production --filter server --filter shared

COPY shared/ shared/
COPY server/src/ server/src/
COPY server/prisma/ server/prisma/
COPY server/prisma.config.ts server/
COPY --from=build-server /app/server/prisma/generated server/prisma/generated
COPY --from=build-client /app/client/dist client/dist

EXPOSE 3001

# Run migrations, seed, then start (run from server/ so prisma.config.ts is auto-loaded)
WORKDIR /app/server
CMD ["sh", "-c", "bunx prisma migrate deploy && bun prisma/seed.ts && exec bun src/index.ts"]
