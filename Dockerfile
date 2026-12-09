# syntax=docker/dockerfile:1

# ---------- base: shared runtime packages ----------
FROM node:22-bookworm-slim AS base
# OpenSSL is required by Prisma engines; ca-certificates for outbound HTTPS (AI provider).
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# ---------- deps: install node_modules ----------
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# ---------- builder: build the Next.js app ----------
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build context never contains .env (see .dockerignore); config comes from
# compose environment at runtime.
RUN npx prisma generate && npm run build

# ---------- runner: minimal production image ----------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production \
    UPLOAD_DIR=/app/uploads \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN mkdir -p /app/uploads

# Standalone server (includes traced node_modules + generated Prisma client)
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Prisma schema + CLI so the container can run `prisma migrate deploy` on start
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma

EXPOSE 3000
# Apply pending migrations, then start the standalone server.
CMD ["sh", "-c", "npx prisma migrate deploy && node server.js"]
