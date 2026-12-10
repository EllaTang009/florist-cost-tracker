# Florist Cost Tracker

Track flower and supply purchases for a flower shop: multiple suppliers, unit
conversion (bunches → stems), bilingual UI (English / 简体中文), and monthly
cost reports.

Stack: Next.js (App Router) + TypeScript + Tailwind CSS · PostgreSQL via
Prisma · Docker Compose.

## Quick start (Docker)

Requires [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```powershell
Copy-Item .env.example .env   # one-time, sensible defaults included
docker compose up --build
```

- App: http://localhost:3000
- Health: http://localhost:3000/api/health → `{"status":"ok","database":"up"}`
- Stop: `docker compose down` (data in the `db_data` and `uploads` volumes
  survives down/up; `docker compose down -v` would delete it)

### Database commands

Migrations are applied automatically when the app container starts.

```powershell
# Seed the database with demo data (run while the stack is up)
npm run docker:seed
# ...which is shorthand for:
docker compose exec app node prisma/seed.mjs

# Apply migrations manually (optional, normally automatic)
docker compose exec app node node_modules/prisma/build/index.js migrate deploy
```

### Rebuild from scratch

```powershell
docker compose build --no-cache
docker compose up
```

## Local development (without Docker for the app)

```powershell
docker compose up -d db        # database only
npm install
npx prisma generate            # after changing prisma/schema.prisma
npx prisma migrate deploy      # or: npm run db:migrate
npm run db:seed
npm run dev                    # http://localhost:3000
```

`DATABASE_URL` in `.env` points at `localhost:5432` for this workflow.

## AI receipt extraction (Phase 4)

Configured entirely via environment variables (see `.env.example`):

- `AI_PROVIDER=mock` (default) — built-in demo extractor, no API key needed.
  Used automatically whenever `AI_API_KEY` is empty.
- `AI_PROVIDER=openai-compatible` — any OpenAI-compatible chat/vision API;
  set `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL` explicitly.
