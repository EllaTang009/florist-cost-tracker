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

The owner of a small retail flower shop in California (the project's real
user). The owner buys fresh flowers from local wholesale flower markets
(paper invoices in USD, priced per bunch), buys packaging supplies such as
wrapping paper, ribbon and bags from Taobao stores in China (screenshots,
paid in CNY and shipped by sea), and sells bouquets on the shop's own
Shopify website. Everything is usable in 简体中文 or English — the
bilingual UI is a hard requirement, enforced by a test.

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
5. **Wilted flowers**: record wastage (e.g. 5 roses thrown out); stock and
   the month's wastage cost update.
6. **Stocktake**: count the cooler and shelves, enter the counted
   quantities, confirm — the book stock is corrected and the shortfall is
   reported as a stocktake loss.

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
- **Tests** — Node's built-in test runner (`node --test`), about 100
  tests: pure unit tests + database-backed suites against a dedicated
  `florist_test` database (never the development data)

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
git clone https://github.com/EllaTang009/florist-cost-tracker.git
cd florist-cost-tracker
Copy-Item .env.example .env
```

```bash
# macOS / Linux
git clone https://github.com/EllaTang009/florist-cost-tracker.git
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

### 3. Seed demo data (one-off, Docker only — no Node.js needed)

Open a second terminal in the project folder (or start the stack with
`docker compose up --build -d` so the first terminal stays free), then:

```powershell
docker compose run --rm migrate npm run db:seed
```

```bash
# macOS / Linux — identical
docker compose run --rm migrate npm run db:seed
```

If Node.js is installed on the host, `npm run docker:seed` is a shortcut
for the same command. The seed is idempotent (safe to run twice) and never
calls the website or any AI service — demo suppliers, items, purchases,
products, sales, wastage and a stocktake are created locally.

Refresh http://localhost:3000 — the dashboard now has numbers, and the
whole demo walkthrough below works.

### Data persists

`docker compose down` keeps the data (named volumes `db_data` and
`uploads`); `docker compose up` brings it back. **`docker compose down -v`
deletes it** — only use `-v` when you mean it. To verify persistence:

```powershell
# 1. create a purchase or a sale in the app, then:
docker compose down
docker compose up -d
# 2. refresh http://localhost:3000 — the record is still there
```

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

…or entirely in Docker (recommended — no host Node needed):

```powershell
docker compose run --build --rm test
```

```bash
# macOS / Linux — identical
docker compose run --build --rm test
```

The suite never touches the development database: `tests/ensure-test-db.mjs`
derives `florist_test` from `DATABASE_URL` (refuses to run unless the name
contains "test"), creates + migrates + truncates it, and every suite cleans
up its own fixture rows.

## Demo walkthrough (about 10 minutes, seeded data, demo mode)

**Workflow 1 — receipt to cost per stem**

1. **Dashboard** (http://localhost:3000): this month's spend, sales,
   profit, and stock warnings at a glance.
2. **Scan a receipt** (Purchases → Scan receipt): pick a demo scenario
   (a USD flower-market receipt or a CNY Taobao screenshot) and upload any
   image — in demo mode the image content is not read. Press
   **Extract with AI**. On the review screen: a known name is matched
   through an alias, an unknown flower is drafted as a new item, and a line
   bought by the bunch is flagged until you enter **stems per bunch**
   (whole numbers only). Confirm is blocked until every row is valid.
3. Press **Confirm** — the order appears in Purchases with its purchase
   date, entry time, source "Receipt scan", stems, and cost per stem. Open
   it to see the receipt image. For a CNY order, the month-start exchange
   rate and the USD amount are shown.
4. **Invalid input check**: create a manual purchase with a bunch line and
   no stems-per-bunch, or a decimal like 12.5 — the form and the API both
   refuse it with a clear message.

**Workflow 2 — product to profit**

5. **Products**: open a bouquet → **Edit recipe** on one size → each line
   shows `quantity × average cost = line cost` (tap the unit cost to see
   which purchases it comes from). Try **AI suggest recipe** on a size
   without a recipe — the draft only pre-fills the editor; nothing is saved
   until you press Save.
6. **Sales**: record a sale of that size — the cost of goods is
   snapshotted, and the margin appears in the sales list.
7. **Stock**: the flowers used by the recipe went down. Record a
   **wastage** (e.g. 5 wilted roses), then run a **stocktake** and change
   one counted quantity — the difference is booked as a stocktake loss.
8. **Reports**: by item / category / supplier / product, trend, and
   cost-per-stem history — all in USD; revenue, cost of goods, gross
   profit, wastage and stocktake loss for the month.

**Persistence**: `docker compose down`, `docker compose up -d`, refresh —
everything you created is still there.

**Optional (needs internet / an API key)**

- **Website sync** (Products → Sync from website): lists the products of
  the shop's Shopify website; tick a few to import them with their sizes
  and prices; they appear as "Needs recipe".
- **Real AI**: set `AI_PROVIDER=openai-compatible`, `AI_API_KEY`,
  `AI_BASE_URL` and `AI_MODEL` in `.env`, then
  `docker compose up -d --force-recreate app`. The demo-mode badge
  disappears and real receipt photos are read.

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
- **AI accuracy.** In demo mode the mock provider returns fixed sample
  data and does not read the image. With a real model, extraction quality
  depends on the model and the photo, which is why every AI result goes
  through a human review screen before anything is saved.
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
- **Shelf life and the real cost of perishables.** Fresh-cut flowers must
  sell within about a week; unsold stems become wastage. Planned: a shelf
  life per item, "expired stock" alerts with one-click wastage, an
  effective cost per *sold* stem ((cost of sold + wasted stems) ÷ stems
  sold), wastage rate per flower, and product margins after expected
  wastage.
- **Landed cost for overseas supplies.** Taobao orders are shipped by sea;
  a future "shipment" record could allocate freight and duties across the
  orders it carries.
