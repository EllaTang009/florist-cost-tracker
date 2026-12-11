# Development log — directed decisions

Every non-obvious decision in this project was made the same way: find the
real problem, weigh the options, decide, and verify with a test. This log
records the ones a reviewer would ask about. (Formulas themselves live in
[CALCULATIONS.md](CALCULATIONS.md); the data model in [ERD.md](ERD.md).)

At the time of writing the suite has **100 tests** (`npm test`): pure unit
tests plus database-backed suites that run against a dedicated
`florist_test` database (never the development data).

---

### 1. Money is stored twice: original currency **and** base currency

- **Problem**: the shop buys in USD and CNY; reports must compare months in
  one currency, but a CNY order's USD value depends on a rate that changes
  monthly.
- **Found**: converting at read time would make old reports drift whenever
  rates change, and rates are only knowable per purchase month.
- **Decision**: every order and line stores both the original amounts and
  base-currency (USD) amounts, computed once at write time. Reports read
  the base columns and never re-convert.
- **Result**: historical reports are frozen facts. Verified in the
  purchase-math and reports suites.

### 2. Monthly reference exchange rates, cached in the database

- **Problem**: entering a CNY order needs a rate; the owner should not have
  to type one, and ad-hoc web lookups give inconsistent numbers.
- **Found**: public Frankfurter/ECB feed publishes monthly rates; caching
  per currency+month in the `ExchangeRate` table costs one row per month
  and works offline after the first fetch.
- **Decision**: orders default to the cached month-start rate
  (`rateSource=auto`, with its publication date kept), while a manual rate
  override is always allowed (`rateSource=manual`). Network failures degrade
  gracefully (warning, order still saveable).
- **Result**: predictable, auditable rates; the fx suite covers cache
  hits, misses and fallback.

### 3. Unit conversion with per-supplier memory

- **Problem**: flowers are costed per stem but bought by bunch/box; the
  factor ("1 bunch = 20 stems") varies by supplier and item.
- **Found**: the same supplier + item + unit pair almost always has the
  same factor; asking for it every time causes wrong cost data.
- **Decision**: `ConversionFactor` remembers the factor per
  supplier+item+unit; item-level defaults fill the very first purchase;
  countable base units (stems, sheets, pieces, blocks) reject fractional
  factors (`FACTOR_INTEGER`), measurable ones (meters) accept decimals.
- **Result**: the second order from any supplier pre-fills correct factors;
  the whole-number rule is tested at both the schema and service level.

### 4. Decimal-exact money end to end

- **Problem**: floats produce 0.1 + 0.2 ≠ 0.3 artifacts — unacceptable for
  money that must reconcile to the cent.
- **Found**: Prisma supports `Decimal` columns; `decimal.js` handles
  server-side arithmetic.
- **Decision**: `Decimal` columns everywhere money appears; services
  compute with `decimal.js`; rounding happens exactly at the documented
  points (unit costs to 4 decimals, reported money to 2). The browser
  preview is display-only; the server recomputes everything on save.
- **Result**: the purchase-math suite pins the rounding rules with exact
  assertions.

### 5. Date-only dates (`@db.Date`, UTC-noon storage)

- **Problem**: a purchase made on Jan 31 in one time zone can render as
  Feb 1 in another; "this month's spend" must be unambiguous.
- **Found**: JavaScript `Date` + time zones is the classic drift bug;
  PostgreSQL's `date` type has no time component at all.
- **Decision**: business dates are `@db.Date` columns; inputs are strict
  `YYYY-MM-DD` strings validated as **real calendar dates** (a regex alone
  let "2030-13-45" through — now rejected); Prisma rows are stored at UTC
  noon and parsed as local calendar dates on display.
- **Result**: monthly grouping never shifts; validation tests cover
  impossible dates, leap years and zero components.

### 6. Receipt scanning: AI drafts, the human confirms, one service path

- **Problem**: photographing receipts is the main entry path, but AI
  extraction can be wrong in ways that silently corrupt cost data.
- **Found**: the failure modes are known (unmatched item names, missing
  factors, wrong numbers, low confidence) and can be surfaced as review
  badges rather than hidden.
- **Decision**: `ReceiptExtractor` interface with `mock` and
  `openai-compatible` implementations; strict zod-validated JSON output;
  the raw provider response is kept verbatim in `ReceiptFile.extractedJson`
  for audit; **confirming** runs the same server-side purchase service as
  manual entry, in one transaction. Nothing is written before Confirm.
- **Result**: an AI mistake can only produce something a human visibly
  reviewed; receipt-draft and purchase-math suites pin the behavior.

### 7. Weighted-average cost + COGS snapshots

- **Problem**: the cost of a rose changes with every purchase; a bouquet
  sold today at last month's average would make margin numbers drift.
- **Found**: inventory accounting's standard answer is weighted average
  cost (WAC) for current valuation, plus snapshotting at transaction time
  for historical facts.
- **Decision**: stock and item unit costs use WAC (recomputed from
  purchases); each **sale** snapshots its COGS from the averages at sale
  time; wastage is valued at the then-current average. Reports use sale
  snapshots, so they are stable forever.
- **Result**: the stock suite verifies average-cost math and the sale
  snapshot behavior against the real database.

### 8. AI recipe drafts: a pre-fill, never a write

- **Problem**: typing a bouquet's recipe by hand means transcribing what
  the product photo already shows; naive "AI saves the recipe" would
  create unreviewable data.
- **Found**: the same human-in-the-loop pattern as receipt scanning
  generalizes: draft → review → explicit save; unmatched AI items and
  low-confidence rows can be surfaced instead of trusted.
- **Decision**: "AI suggest recipe" returns a draft that only pre-fills
  editor rows; rows the AI cannot match to a known item block Save until
  resolved (they suggest creating the item first); confidence < 0.6 gets a
  "double-check" badge; a stem-count sanity check compares the recipe's
  flower total with the size title ("Small — 20 stems").
- **Result**: the recipe-ai suite covers schema validation, exact/alias/
  token matching, the stem check and the mock provider.

### 9. Website sync: read the public catalog, archive instead of delete

- **Problem**: the shop's Shopify website is the product source of truth;
  hand-copying titles, sizes and prices is busywork and drifts.
- **Found**: `products.json` is public — no API key, no Admin API, no
  writes; products tracked in the app can diverge (owner-archived) from
  website-archived ones.
- **Decision**: server-side-only sync (the browser never calls the
  website); first sync imports nothing but establishes a baseline
  (`SeenWebsiteProduct`), later syncs show "new on website" for one-click
  import; tracked products auto-update on every sync; website removal
  **archives** (never deletes — sales history), and a returning product is
  reactivated automatically, while owner-archived products stay archived.
- **Result**: the shopify-sync suite covers import, update, archive and
  the owner-archive escape hatch.

### 10. Bilingual UI as a hard requirement, enforced by a test

- **Problem**: the owner works in 简体中文; the course and documentation
  are in English — either language must be complete, not decorative.
- **Found**: hand-maintained message files drift; a missing key renders
  raw keys or English fallbacks that nobody notices until demo day.
- **Decision**: next-intl with `en` and `zh-CN` message files of identical
  shape; an **i18n test** extracts every `t("…")` key from the source and
  fails if a key is missing in either language (including enumerated
  families like `category_*`).
- **Result**: both languages stay complete by construction; every error
  code the API can return has a bilingual human message.

### 11. Sticky headers with a documented offset ladder

- **Problem**: long lists (stock, reports) lose their column headers when
  scrolling, but naive `position: sticky` on everything overlaps the
  navigation.
- **Found**: the app has three sticky bands: navigation (3.5rem), page
  header (4.5rem), optional toolbar (2.5rem) — thead offsets follow
  arithmetically.
- **Decision**: nav `top-0`, page header `top-14`, toolbars `top-[8rem]`,
  standard theads `top-[11.5rem]`, deeper stacks (stock, reports) at 15rem
  / 15.5rem; phones keep only the nav sticky (space is too tight
  otherwise).
- **Result**: every list page scrolls with headers and filters visible;
  verified per page on desktop and mobile widths.

### 12. Test isolation: a guarded `florist_test` database

- **Problem**: database-backed tests against the development data would
  either see (and then delete!) real records or fail on assumptions.
- **Found**: the danger is pointing the suite at the wrong database; a
  naming guard makes the mistake impossible rather than discouraged.
- **Decision**: `npm test` first runs `tests/ensure-test-db.mjs`: it
  derives `…/florist_test` from `DATABASE_URL` (or `TEST_DATABASE_URL`),
  **refuses to run unless the database name contains "test"**, creates +
  migrates + truncates it; suites mark fixture rows
  (`stock-test-`/`report-test-`/`preserve-test-`) and clean them up; an
  idempotent cleanup script (`prisma/cleanup-test-data.mjs`) exists for
  any interrupted run.
- **Result**: `npm test` is safe to run anywhere, anytime; the same suite
  also runs in Docker (`docker compose run --build --rm test`).

### 13. Docker-first delivery with a one-off migrate service

- **Problem**: "clone → running app" must be one command for a grader, on
  Windows or macOS, without host Node at all if desired.
- **Found**: one multi-stage Dockerfile can serve four roles: `deps`
  (node_modules), `migrator` (full deps + Prisma CLI), `builder` (source +
  dev deps), `runner` (Next standalone, minimal).
- **Decision**: compose runs `db` (postgres:16-alpine + `db_data` volume),
  a one-off `migrate` service (`prisma migrate deploy`, exits 0), and
  `app` (waits for a healthy db and a completed migrate). Seeding is a
  deliberate one-off (`npm run docker:seed`); tests run via the `test`
  profile. Next.js ships in `standalone` output — which is also why the
  root `package.json` must stay **without** `"type": "module"`: the
  standalone server is CommonJS and inherits the root package.json.
- **Result**: `docker compose up --build` is the entire setup; the
  `migrate-1` "Exited (0)" container is documented as expected.

### 14. One raw-SQL exception to the ORM, with a provenance payoff

- **Problem**: showing *why* an item's average cost is what it is (which
  purchases, which supplier, when) looked like N+1 queries per row.
- **Found**: a single SQL query with a `COUNT`/`MAX` join and a `LATERAL`
  subquery (latest purchase line per item + its supplier) answers the
  whole table at once; Prisma has no window/LATERAL equivalent.
- **Decision**: exactly one raw-SQL view (`/api/stock`) enriches the stock
  rows with purchase count, last purchase date and last supplier — the
  provenance shown in the UI's unit-cost tooltips. The query lives in one
  tested module (`stock.ts`); everything else stays ORM.
- **Result**: the stock suite asserts the provenance fields (count, date,
  supplier) against the real database; the UI shows provenance with zero
  extra requests.
