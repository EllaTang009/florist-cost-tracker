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

## Product catalog — sync from the shop website

Products can be tracked in two ways: created by hand (with a recipe) or
synced from the shop's own website (Shopify). The website is only read by
the SERVER (`SHOP_URL` in `.env`, default `https://1stbouquet.com` — its
public `products.json`, no API key); the browser never calls the shop.

- **Products page → "Sync from website"**: reads the whole catalog (~120
  products, paged) and shows a selection list (image, title, sizes with
  prices, search box). Only the products you tick are imported. "Sync
  tracked products" updates the ones already tracked without importing.
- **Every sync**: tracked products are updated automatically — title,
  image, description, sizes and prices follow the website. Past sales keep
  their recorded price and COGS. Tracked products that disappear from the
  website are archived (never deleted — they may have sales history) and
  come back automatically if the website restores them. A product YOU
  archived (stop tracking) stays archived.
- **New on website**: after the first sync (which only establishes a
  baseline), products that appear on the website later show up in a list
  with a count badge — import each with one click or dismiss it.
- **Per size**: each website size (Medium / Large / …) is a variant with
  its own price and its own recipe. Single-size products get one variant
  called "Standard". Imported variants show as "Needs recipe" until you
  fill their bill of materials (the website's stem guide is shown as a
  hint: Mini 3–5, Small 7–9, Medium 13–16, Large 20–23, Extra Large 27–30
  stems).
- **Offline / graders**: the seed never calls the website; demo products
  work without network. Sync is an optional action.
- If the website is unreachable the sync fails with a bilingual message
  and the existing data is kept unchanged.

## AI recipe draft — one click, always confirmed by you

Filling a variant's recipe by hand means transcribing what the website
photo already shows. The recipe editor (Products → Edit recipe) has an
**"AI suggest recipe"** button:

- **What is sent**: the product's website image, title and description, the
  size title ("Small — 20 stems", "9+1") and the shop's material list —
  nothing else. The same provider configuration as receipt scanning is used
  (`mock` by default, no API key needed; `openai-compatible` reads the
  image from the public website URL — the browser never uploads anything).
- **What comes back**: a DRAFT that only pre-fills the editor rows. Nothing
  is saved — the recipe still goes through the same Save button and the
  same server-side validation as a hand-typed one.
- **AI names stay visible**: rows the AI could not match to a known item
  are highlighted and say what it suggests ("AI suggests a new material:
  Peony — create it on the Items page, then pick it here"); Save stays
  disabled while such a row is unresolved. Low-confidence rows (AI
  confidence < 0.6) get a "double-check" badge, mirroring receipt review.
- **Stem-count check**: when the size title names a stem count, the app
  adds up the FLOWER lines and warns (non-blocking, bilingual) when the
  recipe doesn't add up to it — "This size looks like 20 stems, but the
  recipe adds up to 24."

## Receipt scanning — photo → AI → review → confirm (Phase 3)

The main way to enter purchases: photograph the paper receipt at the flower
market (or screenshot a Taobao order) and let AI draft the order.

1. **Upload** (`/purchases/scan`, mobile-first): take a photo with the camera
   or pick from the gallery. JPG/PNG/WebP/HEIC (converted server-side), up to
   10 MB per image; large photos are resized before going to the AI. Several
   photos can be pages of one receipt or separate receipts — you choose.
2. **Extract**: the `ReceiptExtractor` interface has two implementations —
   `mock` (default, no API key: picks a demo scenario and returns realistic
   data) and `openai-compatible` (sends the images + the shop's known items,
   aliases and units, expects strict JSON, validated with zod, one retry).
   The raw AI output is kept in `ReceiptFile.extractedJson` for audit.
3. **Review**: receipt image on one side, editable draft on the other.
   Supplier and item names are matched automatically (exact → alias →
   unmatched: pick or quick-create inline, with a "remember as alias"
   checkbox). Units like 扎/bunch normalize to BUNCH; conversion factors
   prefill from memory or the item default. Row badges flag unmatched items,
   missing factors, bad numbers and low AI confidence; a warning shows
   possible duplicates (same supplier + date + total).
4. **Confirm**: nothing is saved before this. Confirming runs the SAME
   server-side service as manual entry (same validation, decimal-exact
   math, factor memory) in one transaction, with source `AI` and the receipt
   photos attached to the order.

## Manual purchase orders (fallback)

- Record orders from any supplier in USD or CNY; CNY orders are converted to
  the base currency with a per-order exchange rate (prefilled with the last
  rate you used for that currency).
- Flowers can be bought by bunch/box; enter how many stems one bunch contains
  once — the app remembers the factor per supplier + item + unit and pre-fills
  it on the next order.
- Per line you can enter either a per-unit price or the line total; cost per
  stem/sheet/etc. is always computed.
- All amounts are recalculated server-side on save (decimal-exact); the form
  preview is the same math.

## AI provider configuration

Configured entirely via environment variables (see `.env.example`):

- `AI_PROVIDER=mock` (default) — built-in demo extractor, no API key needed.
  Used automatically whenever `AI_API_KEY` is empty; the scan page offers
  demo scenarios (USD paper receipt / CNY Taobao screenshot) and shows a
  "Demo mode" badge.
- `AI_PROVIDER=openai-compatible` — any OpenAI-compatible chat/vision API;
  set `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL` explicitly.

Switching to a real provider later (in `.env`, then restart the stack):

```powershell
AI_PROVIDER=openai-compatible
AI_API_KEY=sk-...              # required — without it demo mode is used
AI_BASE_URL=https://api.openai.com/v1   # or any OpenAI-compatible endpoint
AI_MODEL=gpt-4o-mini           # any vision-capable chat model
```

```powershell
docker compose up -d --force-recreate app   # apply new env in Docker
# or for local dev: just restart npm run dev
```

## Tests

Tests cover the purchase math (unit conversion, rounding, currency
conversion), the AI extraction schema, the AI recipe draft (schema, item
matching, stem-count check, mock provider), unit normalization, supplier/item
matching, the duplicate check, the mock provider — plus database-backed
suites that exercise WAC costing, reports and the edit-preservation rules
through the real services.

```powershell
npm test
```

Tests never touch the development database (`florist`). `npm test` first
runs `tests/ensure-test-db.mjs`, which

1. resolves the test connection from `TEST_DATABASE_URL`, or derives
   `postgresql://…/florist_test` from `DATABASE_URL` (same server),
2. refuses to run unless the database name contains "test" (guard against
   pointing the suite at real data),
3. creates the database if missing, applies every Prisma migration to it,
4. truncates all data tables so every run starts empty.

Individual suites then create their own fixture rows (marked
`stock-test-` / `report-test-` / `preserve-test-`) and delete them again.

If an interrupted earlier run ever leaks test rows into the development
database, inspect and clean them with the idempotent cleanup script:

```powershell
node prisma/cleanup-test-data.mjs          # dry run: prints what it would delete
node prisma/cleanup-test-data.mjs --apply  # delete those rows (+ upload files)
```

It only deletes rows carrying the test markers or far-future test dates
(years ≥ 2030); seed and business data are never matched.

The suite can also run inside Docker against the compose database — this
creates the same `florist_test` database on the `db` container:

```powershell
docker compose run --build --rm test
```

## Future work

- **Photo stocktake.** The stocktake runner already accepts reference photos
  of shelves; a future version could read the counted quantities from those
  photos (vision AI) the same way receipt scanning extracts purchase lines —
  propose draft counts per item, keep the human in the loop to confirm, and
  never save before confirmation.

