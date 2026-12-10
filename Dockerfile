# syntax=docker/dockerfile:1

# ---------- base: shared runtime packages ----------
FROM node:22-bookworm-slim AS base
# OpenSSL is required by Prisma engines; ca-certificates for outbound HTTPS (AI provider).
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# ---------- deps: install the FULL node_modules tree ----------
# The Prisma CLI has transitive dependencies (e.g. `effect`) — never copy
# individual packages out of this stage; use the `migrator` target instead.
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# ---------- migrator: one-off service that applies migrations ----------
# Full node_modules + prisma/schema.prisma + prisma/migrations + seed script.
# Compose runs this as the `migrate` service (target: migrator); the app
# service waits for it to complete successfully. The CLI is invoked directly
# through node — no PATH / node_modules/.bin dependency.
FROM deps AS migrator
RUN node node_modules/prisma/build/index.js generate
# The seed imports the shared pure math module (node type stripping) —
# keep it in sync with the app by copying the very same file.
COPY src/lib/purchase-math.ts ./src/lib/purchase-math.ts
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# ---------- builder: build the Next.js app ----------
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN node node_modules/prisma/build/index.js generate && npm run build

# ---------- runner: minimal app runtime (no Prisma CLI) ----------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production \
    UPLOAD_DIR=/app/uploads \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN mkdir -p /app/uploads

# Standalone server (includes traced node_modules + the generated Prisma
# client with the debian-openssl-3.0.x query engine from binaryTargets)
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

EXPOSE 3000
CMD ["node", "server.js"]
