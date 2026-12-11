# Data model (ERD)

19 tables, generated from `prisma/schema.prisma` (a test,
`tests/erd-doc.test.mjs`, fails the build if a schema model is missing from
this document).

## Entity-relationship diagram

```mermaid
erDiagram
    Supplier ||--o{ PurchaseOrder : "placed"
    Supplier ||--o{ ConversionFactor : "remembers"
    PurchaseOrder ||--o{ PurchaseLine : "contains"
    PurchaseOrder |o--o{ ReceiptFile : "receipt photos"
    Item ||--o{ PurchaseLine : "bought as"
    Item ||--o{ ItemAlias : "also called"
    Item ||--o{ ConversionFactor : "factors"
    Subcategory ||--o{ Item : "groups"

    Product ||--o{ ProductVariant : "sold in sizes"
    ProductVariant ||--o{ ProductLine : "recipe"
    Item ||--o{ ProductLine : "material"
    Product |o--o| Photo : "hero photo"

    Product ||--o{ Sale : "sold as"
    ProductVariant ||--o{ Sale : "size sold"
    Sale ||--o{ SaleLine : "consumed"
    Item ||--o{ SaleLine : "material"

    Item ||--o{ Wastage : "thrown out"
    Stocktake ||--o{ StocktakeLine : "counted"
    Item ||--o{ StocktakeLine : "counted"
    Stocktake |o--o{ Photo : "reference photos"

    SeenWebsiteProduct {
        string shopifyId
        datetime dismissedAt
    }
    ExchangeRate {
        string currency
        date rateDate
        decimal rate
    }
```

## What each table is for

| Model | Purpose |
| --- | --- |
| **Supplier** | A market/vendor (bilingual name, at least one required; type: flower market / Taobao / supply store / other). Deactivated, never deleted while orders reference it |
| **Subcategory** | Owner-defined grouping of supplies (e.g. ribbon, foam) per category; optional per item |
| **Item** | A purchasable material: category (FLOWER/SUPPLY), immutable **base unit** (stems for flowers; sheet/roll/meter/block/piece/box/pack for supplies), optional low-stock threshold. Deactivated (never deleted) once purchased |
| **ItemAlias** | Alternative market names for one item (e.g. 卡罗拉 ↔ "Red Rose") — used to auto-match receipt text |
| **ConversionFactor** | Remembered "how many base units one purchase unit is" per **supplier + item + unit**; pre-fills future orders |
| **PurchaseOrder** | One purchase: supplier, date (`@db.Date`), source (MANUAL/IMPORT/AI), original currency + rate, fees, totals in original currency **and** base |
| **PurchaseLine** | One line of an order: raw receipt text (audit), quantity + purchase unit + factor, per-unit price and/or line total, computed cost per base unit (both currencies) |
| **ReceiptFile** | Uploaded receipt photo/screenshot (web path + original for audit), extraction status, and the **raw AI JSON**; linked to the order after confirm |
| **ExchangeRate** | Cached monthly reference rate per currency + month (from the Frankfurter/ECB feed); fills orders automatically, overridable per order |
| **Product** | A sellable product (bouquet…): bilingual name, denormalized display price (cheapest active variant), archive flag distinguishing *sync-archived* (website removed it) from *owner-archived* |
| **ProductVariant** | One size of a product (Medium, 9+1, …) with its own price + website title; the recipe owner. Single-size products get a "Standard" variant |
| **ProductLine** | One recipe line: which item and how many **base units** per single sale of the variant (whole numbers for countable units) |
| **Sale** | One sale: date, product + size, quantity, unit price, and a **snapshot of COGS** (past sales never recompute when later purchases change the average cost) |
| **SaleLine** | Per-item material consumption of a sale (recipe × quantity, possibly adjusted per sale) with per-unit cost snapshot |
| **Wastage** | Items thrown out: date, quantity (base units), reason, cost at the then-current average |
| **Stocktake** | A physical count (date, status DRAFT/CONFIRMED, note); confirming writes adjustment movements so book stock matches reality |
| **StocktakeLine** | Counted quantity per item, with the book quantity at count time (the diff) |
| **Photo** | Uploaded images: product hero photo (unique per product) or stocktake reference photos |
| **SeenWebsiteProduct** | Sync bookkeeping: every website product ever seen (for the "new on website" list, dismissable) |

## Design rules worth knowing

- **Money is decimal-exact**: every amount is a `Decimal` column; floats
  never touch the database. Original-currency values *and* base-currency
  values are computed at write time, so reports never re-convert.
- **Dates are date-only** (`@db.Date`): monthly grouping can never drift by
  time zone.
- **Deletes are disciplined**: rows with history (items, suppliers,
  products) are deactivated/archived, never deleted; foreign keys are
  `Restrict` (the API returns a friendly "already used elsewhere" error) or
  `Cascade` (a purchase order's lines die with it).
- **The formula sheet** for everything computed on these tables lives in
  [CALCULATIONS.md](CALCULATIONS.md).
