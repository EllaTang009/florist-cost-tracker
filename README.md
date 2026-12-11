# Florist Cost Tracker

A bilingual (English / 简体中文) web app that answers the question a small
flower shop owner asks every day: **"Am I actually making money on each
bouquet?"**

## The problem it solves

A retail florist buys flowers and supplies from several suppliers — some
invoiced in USD, some in CNY, flowers sold by the bunch but costed by the
stem, supplies by sheet, roll or meter. Receipts are paper photos or Taobao
screenshots. Spreadsheets lose track of unit conversions, exchange rates and
what a bouquet actually consumes.

This app turns that chaos into numbers:

- **Purchases** — photograph a receipt, AI drafts the order (items, units,
  conversion factors, prices), the owner reviews and confirms. Manual entry
  and editing work too. Every amount is recalculated server-side with
  decimal-exact math and stored in the original currency **and** the base
  currency (USD).
- **Unit conversion with memory** — "one bunch = 20 stems" is remembered per
  supplier + item + unit and pre-filled on the next order.
- **Products & recipes** — what a Small bouquet consumes (e.g. 9 × rose,
  3 × eucalyptus, 1 × wrapping sheet), synced from the shop's own website
  (Shopify `products.json`, no API key) or created by hand. Each size has
  its own recipe and price. An **AI recipe draft** pre-fills recipes from
  the product photo — always reviewed before saving.
- **Cost & margin** — weighted-average unit cost per item (with provenance:
  which purchases, which supplier, when), live recipe cost per size, margin
  per sale, monthly cost reports by item / category / supplier / product.
- **Sales & stock** — recording a sale consumes the recipe lines and
  snapshots the cost of goods; book stock = purchased − sold − wasted ±
  stocktake adjustments. Wastage and stocktakes are first-class.

### Target user

The owner of a one-person retail flower shop (the project's real user:
a California florist who buys at Chinese-language wholesale markets and
sells on a Shopify website). Everything is usable in 简体中文 or English —
the bilingual UI is a hard requirement, enforced by a test.

### Use cases (typical week)

1. **After the flower market run**: photograph the paper receipt
   (`/purchases/scan`), review the AI draft, confirm. Stock and unit costs
   update immediately.
2. **A CNY order arrives** (Taobao): same flow — the order is stored in CNY
   and USD at the month's reference rate (or a manual rate).
3. **A bouquet is sold**: record the sale in one form (size pre-fills the
   recipe); the app computes COGS from the snapshot and updates stock.
4. **Monday morning**: check the dashboard and monthly reports — spend by
   category, margin by product, low/negative stock flagged.
5. **Quarterly stocktake**: count shelves, confirm, and the book stock is
   corrected with a loss report.

## Tech stack

- **Next.js 16 (App Router) + React 19 + TypeScript** — UI, server routes
  (`src/app/api/**`), business logic (`src/lib/**` services)
- **Tailwind CSS 4** — styling (including the sticky-header layout)
- **PostgreSQL 16 via Prisma 6** — decimal-exact money, `@db.Date` columns
- **next-intl** — bilingual UI (en / zh-CN)
- **AI integration** — `ReceiptExtractor` and `RecipeSuggester` interfaces
  with two implementations each: `mock` (built-in demo, no API key) and
  `openai-compatible` (any OpenAI-compatible vision endpoint)
- **Docker Compose** — one command runs database + migrations + app;
  a `test` profile runs the test suite in a container
- **Tests** — Node's built-in test runner (`node --test`), 99 tests:
  pure unit tests + database-backed suites against a dedicated
  `florist_test` database

**Requirement: [Docker Desktop](https://www.docker.com/products/docker-desktop/)**
(the database runs only in Docker; the app itself can run inside Docker or
on the host for development).

## Environment variables

Copy `.env.example` to `.env` — **the defaults are safe and complete**; the
app runs fully in demo mode without any API key.

| Variable | Default | Purpose |
| --- | --- | --- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `florist` / `florist` / `florist` | Database credentials for the Docker `db` service (demo-grade — not secrets; change for a real deployment) |
| `POSTGRES_PORT` | `5432` | Host port for the dev database (local-dev workflow) |
| `APP_PORT` | `3000` | Host port for the app (change if 3000 is taken) |
| `DATABASE_URL` | `postgresql://florist:florist@localhost:5432/florist…` | Prisma connection for host-side commands (`npm run dev`). Inside Docker, compose overrides this to point at the `db` service |
| `BASE_CURRENCY` | `USD` | The shop's home currency; orders are also stored converted into it |
| `UPLOAD_DIR` | `./uploads` | Where receipt photos are stored outside Docker (a named volume inside Docker) |
| `AI_PROVIDER` | `mock` | `mock` = built-in demo extractor/suggester; `openai-compatible` = real vision API |
| `AI_API_KEY` | *(empty)* | API key for the real provider. **Empty = demo mode — the app is fully usable without it** |
| `AI_BASE_URL` | *(empty)* | e.g. `https://api.openai.com/v1` (or any OpenAI-compatible endpoint) |
| `AI_MODEL` | `gpt-4o` | Any vision-capable chat model |
| `SHOP_URL` | `https://1stbouquet.com` | The shop's website — server-side catalog sync of its public `products.json` |
| `TEST_DATABASE_URL` | *(derived)* | Optional override for the test database URL (defaults to `…/florist_test` on the same server) |

Demo mode in one sentence: with `AI_PROVIDER=mock` (the default, also forced
whenever `AI_API_KEY` is empty) receipt scanning offers built-in demo
scenarios and the AI recipe draft returns a demo draft — no external
service, no network, no key needed.

## From zero to running (fresh clone)

> Two equivalent paths: **Docker-only** (recommended — everything in
> containers) or **hybrid** (Docker database + host `npm run dev`).
> Windows PowerShell and macOS/Linux commands are both shown where they
> differ.

### 0. Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) running
- Only for the hybrid path: Node.js 20+ and npm

### 1. Get the code and create `.env`

```powershell
git clone <your-repo-url>
cd florist-cost-tracker
Copy-Item .env.example .env
```

```bash
# macOS / Linux
git clone <your-repo-url>
cd florist-cost-tracker
cp .env.example .env
```

No edits needed — the defaults give you a database, migrations, seed and
demo-mode AI.

### 2a. Docker-only path

```powershell
docker compose up --build
```

```bash
# macOS / Linux — identical
docker compose up --build
```

What happens on first start:

1. images build (app + one-off `migrate` service),
2. `migrate-1` applies every Prisma migration and **exits (0)** — that
   container showing "Exited" is expected, it is a one-off job,
3. `app-1` becomes healthy at **http://localhost:3000**.

Check it:

- App: http://localhost:3000 (switch languages in the header)
- Health: http://localhost:3000/api/health → `{"status":"ok","database":"up"}`

The database starts **empty by design** — the seed is a deliberate step:

### 3. Seed demo data (one-off, Docker)

```powershell
npm run docker:seed
```

```bash
# macOS / Linux — identical
npm run docker:seed
```

(Shorthand for `docker compose run --rm migrate npm run db:seed`. The seed
never calls the website or any AI service — demo products, suppliers,
purchases and sales are created locally.)

Refresh http://localhost:3000 — the dashboard now has numbers, and the
whole demo walkthrough below works.

### Data persists

`docker compose down` keeps the data (named volumes `db_data` and
`uploads`); `docker compose up` brings it back. **`docker compose down -v`
deletes it** — only use `-v` when you mean it. To verify persistence:
create a purchase, `docker compose down`, `docker compose up`, and the
purchase is still there.

### 2b. Hybrid path (dev with hot reload)

```powershell
docker compose up -d db          # database only
npm install
npx prisma generate              # after changing prisma/schema.prisma
npx prisma migrate deploy        # or: npm run db:migrate
npm run db:seed                  # demo data (optional)
npm run dev                      # http://localhost:3000
```

```bash
# macOS / Linux — identical commands
```

`DATABASE_URL` in `.env` already points at `localhost:5432` for this
workflow.

### Running the tests

```powershell
npm test            # host: needs the `db` service running (docker compose up -d db)
```

```bash
# macOS / Linux — identical
```

…or entirely in Docker (no host Node needed):

```powershell
docker compose run --build --rm test
```

The suite never touches the development database: `tests/ensure-test-db.mjs`
derives `florist_test` from `DATABASE_URL` (refuses to run unless the name
contains "test"), creates + migrates + truncates it, and every suite cleans
up its own fixture rows.

## Demo walkthrough (5 minutes, seeded data)

1. **Dashboard** (http://localhost:3000): recent orders, spend, sales and
   low-stock summary at a glance.
2. **Scan a receipt** (Purchases → Scan receipt): pick a demo scenario
   (a USD paper receipt or a CNY Taobao screenshot — demo mode needs no
   real photo), watch the AI extract lines, match items and pre-fill
   conversion factors, fix anything in the review panel, press **Confirm**
   — stock and unit costs update immediately.
3. **Products** (Products page): open a bouquet → **Edit recipe** → see the
   per-size material lines and the live material cost with its provenance
   (which purchases the average comes from). Try **AI suggest recipe** on a
   size that has none (demo mode returns a draft; nothing saves until you
   press Save).
4. **Record a sale** (Sales): pick product + size, save — the sale's cost
   is snapshotted, stock is consumed, margin appears in the history table.
5. **Reports** (Reports): by-item / by-category / by-supplier / by-product
   / trend / single-item history — all in base currency, switch the month
   range freely.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system diagram, the
  receipt-scan sequence, and why the browser never talks to the database
- [docs/ERD.md](docs/ERD.md) — the data model (19 tables) and what each
  entity is for
- [docs/CALCULATIONS.md](docs/CALCULATIONS.md) — every cost formula:
  unit conversion, weighted average, currency conversion, COGS, margins
- [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md) — the directed
  decisions: problem → options → decision → result

## Known limitations & future work

- **Single-user, no accounts.** The app assumes one trusted user (the
  shop owner) on a trusted network; there is no authentication.
- **English AI only in demo mode.** The mock provider returns fixed demo
  scenarios; real extraction quality depends on the configured model.
- **Book stock only.** Negative stock is allowed (it means "a purchase was
  not recorded") rather than blocked — a deliberate choice to never lose a
  sale record.
- **Website sync is one-way** (read-only `products.json`; no Shopify Admin
  API), and importing a Shopify **order** into Sales is future work.
- **Photo stocktake.** The stocktake runner already accepts reference
  photos of shelves; a future version could read the counted quantities
  from those photos (vision AI) the same way receipt scanning extracts
  purchase lines — propose draft counts per item, keep the human in the
  loop to confirm, and never save before confirmation.
