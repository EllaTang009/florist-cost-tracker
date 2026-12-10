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
- The `migrate-1` container shows `Exited (0)` — that is expected: it is the
  one-off migration step and exits successfully after applying migrations.
- Stop: `docker compose down` (data in the `db_data` and `uploads` volumes
  survives down/up; `docker compose down -v` would delete it)

### Database commands

Migrations run automatically in the one-off `migrate` service whenever the
stack starts with a rebuilt image.

```powershell
# Seed the database with demo data (one-off container with full node_modules)
npm run docker:seed
# ...which is shorthand for:
docker compose run --rm migrate npm run db:seed

# Apply migrations manually (optional, normally automatic)
docker compose run --rm migrate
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
