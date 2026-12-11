# Architecture

How the app is put together — layers, boundaries and the reason the
browser never talks to the database directly.

## System diagram

```mermaid
flowchart LR
    subgraph browser["Browser (React client components)"]
        UI["Pages + browsers<br/>(en / zh-CN via next-intl)"]
    end

    subgraph docker["Docker Compose stack (florist-cost-tracker)"]
        subgraph app["app service (Next.js, standalone)"]
            API["Route handlers<br/>src/app/api/**"]
            SVC["Service layer<br/>src/lib/**"]
            AI["AI adapters<br/>src/lib/ai/**"]
            PRISMA["Prisma Client"]
        end

        subgraph db["db service"]
            PG[("PostgreSQL 16")]
        end

        MIG["migrate service<br/>(one-off: prisma migrate deploy)"]
        TEST["test service<br/>(one-off: npm test)"]

        VOLPG[("volume: db_data")]
        VOLUP[("volume: uploads")]

        PG --- VOLPG
        app --- VOLUP
    end

    subgraph external["External services (all optional)"]
        FX["Frankfurter (ECB)<br/>monthly reference rates"]
        SHOP["Shop website (Shopify)<br/>public products.json"]
        AIP["OpenAI-compatible<br/>vision API"]
    end

    UI -->|"apiFetch (JSON)"| API
    UI -->|"photos (FormData)"| API
    API --> SVC
    SVC --> AI
    SVC --> PRISMA
    AI --> PRISMA
    PRISMA --> PG
    MIG --> PG
    TEST --> PG
    SVC -.->|"HTTP, cached in DB"| FX
    SVC -.->|"HTTP, read-only"| SHOP
    AI -.->|"only when configured"| AIP
```

Services in the stack (`docker-compose.yml`):

| Service | Image / build | Role |
| --- | --- | --- |
| `db` | `postgres:16-alpine` | The only stateful service; data lives in the `db_data` volume |
| `migrate` | build target `migrator` (full node_modules) | One-off `prisma migrate deploy`, exits 0 |
| `app` | build target `runner` (Next.js standalone) | The web app; depends on `db` healthy and `migrate` done |
| `test` | build target `builder`, profile `test` | One-off `npm test` against a `florist_test` database |

## Layers (and why the UI never touches the DB)

The browser only ever speaks JSON with Next.js route handlers under
`/api/**`. It has no database URL, no Prisma, no SQL — by design:

1. **Trust boundary.** The database lives on a private Docker network
   (`db:5432` is not published to the world beyond the dev port). Money
   math, validation and authorization of *what* may be written live on the
   server; a malicious or buggy client cannot bypass them.
2. **One calculation, one place.** The same service function backs the
   manual form, the receipt-scan confirm and the AI recipe save. A number
   on screen is always the number the server computed — the form "preview"
   uses the same formulas, but the server recalculates everything on save
   (`purchase-service.ts`), so a tampered client cannot invent costs.
3. **Decimal-exact money.** Prisma `Decimal` columns + `decimal.js` in the
   service layer; rounding happens once, at the documented points (see
   [CALCULATIONS.md](CALCULATIONS.md)). Keeping this out of the browser
   means a sale recorded from a phone computes exactly like one from a
   laptop.

Layer map (inside-out):

- `src/app/api/**` — thin route handlers: parse input (`readJson` +
  zod schemas in `validation.ts`), delegate, map errors
  (`handleRoute` → stable machine codes like `DUPLICATE`, `REFERENCED`,
  `MISSING_FACTOR`).
- `src/lib/*-service.ts` — business logic: purchase orders (transactions,
  factor memory, fee allocation), sales (recipe consumption + COGS
  snapshot), stock (WAC, provenance), reports, products/recipes, Shopify
  sync, FX.
- `src/lib/ai/**` — provider-agnostic interfaces
  (`ReceiptExtractor`, `RecipeSuggester`) with `mock` and
  `openai-compatible` implementations; zod-validated outputs; the raw AI
  response is stored for audit.
- `src/components/**` — React client components; all data flows through
  `apiFetch`, which throws typed `ApiClientError`s carrying the server's
  error code; the UI maps codes to bilingual messages.

## Receipt-scan sequence

The main flow, end to end. Nothing is written to the business tables until
the very last step.

```mermaid
sequenceDiagram
    actor Owner
    participant B as Browser (ReceiptScanClient)
    participant A as /api/receipts/extract
    participant E as ReceiptExtractor (mock | openai-compatible)
    participant P as Prisma / PostgreSQL

    Owner->>B: pick 1–10 receipt photos
    B->>A: POST FormData (photos)
    A->>A: validate type/size, convert HEIC, resize large images
    A->>P: insert ReceiptFile rows (status PENDING)
    A->>E: extract(image paths, known items/aliases/units)
    E-->>A: strict JSON draft (zod-validated, 1 retry)
    A->>P: update ReceiptFile: extractedJson + status DONE
    A-->>B: draft (items, quantities, units, factors, prices)
    B->>B: render review panel<br/>(auto-match items/suppliers, badges for<br/>unmatched rows, missing factors, duplicates)
    Owner->>B: fix / accept rows, press Confirm
    B->>A: POST /api/purchase-orders (source=AI, receipt file ids)
    A->>P: one transaction:<br/>order + lines + factor memory + rate cache
    A-->>B: saved order (redirect to detail)
    Note over Owner,P: raw AI output stays in<br/>ReceiptFile.extractedJson for audit
```

Key property: the AI is a **drafter**, never a writer. The confirm step runs
the exact same server-side service as manual entry — same validation, same
decimal math, same factor memory — so an AI mistake can only ever produce
something a human visibly reviewed.

The same pattern powers the AI recipe draft (Products → Edit recipe →
"AI suggest recipe"): a draft pre-fills the editor, rows the AI could not
match block Save until resolved, and nothing persists before the Save
button.
