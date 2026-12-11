# Data model (ERD)

19 models in `prisma/schema.prisma` (a test, `tests/erd-doc.test.mjs`,
fails if a schema model is missing from this document). Every table has an
auto-increment integer primary key `id`. `PK` = primary key, `FK` = foreign
key, `UK` = unique.

## Entity-relationship diagram

```mermaid
erDiagram
    Supplier ||--o{ PurchaseOrder : "places"
    Supplier ||--o{ ConversionFactor : "remembers factors for"
    Item ||--o{ ConversionFactor : "has factors"
    Subcategory |o--o{ Item : "groups"
    Item ||--o{ ItemAlias : "also called"
    PurchaseOrder ||--o{ PurchaseLine : "contains"
    Item ||--o{ PurchaseLine : "bought as"
    PurchaseOrder |o--o{ ReceiptFile : "evidenced by"

    Product ||--o{ ProductVariant : "sold in sizes"
    ProductVariant ||--o{ ProductLine : "recipe"
    Item ||--o{ ProductLine : "used in"
    Photo |o--o| Product : "hero photo of"

    Product ||--o{ Sale : "sold as"
    ProductVariant ||--o{ Sale : "size sold"
    Sale ||--o{ SaleLine : "consumed"
    Item ||--o{ SaleLine : "consumed in"

    Item ||--o{ Wastage : "wasted"
    Stocktake ||--o{ StocktakeLine : "counts"
    Item ||--o{ StocktakeLine : "counted in"
    Stocktake |o--o{ Photo : "reference photos"

    Supplier {
        int id PK
        string name "Chinese name, nullable"
        string nameEn "nullable; at least one name required"
        enum type "FLOWER_MARKET, SUPPLY_VENDOR, ONLINE_STORE"
        string platform "e.g. Taobao"
        enum defaultCurrency "USD, CNY"
        boolean isActive
    }
    Subcategory {
        int id PK
        string nameZh "UK with category"
        string nameEn
        enum category "FLOWER, SUPPLY"
    }
    Item {
        int id PK
        string nameZh "nullable"
        string nameEn "nullable"
        enum category "FLOWER, SUPPLY"
        enum baseUnit "STEM for flowers"
        int subcategoryId FK "nullable"
        enum defaultPurchaseUnit
        decimal defaultConversionFactor
        decimal lowStockThreshold
        boolean isActive
    }
    ItemAlias {
        int id PK
        int itemId FK
        string alias
        string aliasLower UK "globally unique"
    }
    ConversionFactor {
        int id PK
        int itemId FK "UK with supplierId + purchaseUnit"
        int supplierId FK
        enum purchaseUnit "BUNCH, BOX, ..."
        decimal factor "base units per purchase unit"
    }
    PurchaseOrder {
        int id PK
        int supplierId FK
        date orderDate "purchase date"
        enum source "MANUAL, IMPORT, AI"
        enum currency "USD, CNY"
        decimal exchangeRateToBase
        string rateSource "auto, manual, seed"
        date rateDate
        decimal deliveryFee
        decimal otherFee
        string invoiceNumber
        decimal subtotal "order currency"
        decimal totalBase "USD"
        datetime createdAt "entered at"
    }
    PurchaseLine {
        int id PK
        int orderId FK
        int itemId FK
        string rawItemName "receipt text"
        string rawUnit "receipt text"
        string attribute "e.g. 50CM, WHITE"
        decimal quantity
        enum purchaseUnit
        decimal conversionFactor
        decimal baseQuantity "stems, sheets, meters"
        decimal unitPrice "net price paid"
        decimal listPrice "display only"
        decimal lineTotal
        decimal lineTotalBase "USD"
        decimal costPerBaseUnitBase "USD per stem"
    }
    ReceiptFile {
        int id PK
        int purchaseOrderId FK "nullable until confirmed"
        string storedPath
        string originalName
        enum status "UPLOADED, EXTRACTED, REVIEWED, FAILED"
        json extractedJson "raw AI output"
    }
    ExchangeRate {
        int id PK
        enum currency "UK with month"
        string month "YYYY-MM"
        decimal rate
        date rateDate
        string source "auto, seed"
    }
    Product {
        int id PK
        string nameZh
        string nameEn
        decimal defaultPrice
        int photoId FK "UK, nullable"
        boolean isActive
        boolean archivedByWebsite
        string shopifyId UK "nullable"
        string productUrl
        string imageUrl
    }
    ProductVariant {
        int id PK
        int productId FK "UK with title"
        string shopifyVariantId UK "nullable"
        string title "e.g. Medium, 9+1"
        decimal price
        decimal compareAtPrice
        boolean isActive
    }
    ProductLine {
        int id PK
        int variantId FK "UK with itemId"
        int itemId FK
        decimal quantity "base units per sale"
    }
    SeenWebsiteProduct {
        int id PK
        string shopifyId UK
        json data "catalog entry"
        datetime dismissedAt
    }
    Sale {
        int id PK
        date saleDate
        int productId FK
        int productVariantId FK
        decimal quantity
        decimal unitPrice
        decimal revenue
        decimal cogs "snapshot at sale time"
    }
    SaleLine {
        int id PK
        int saleId FK
        int itemId FK
        decimal quantity "base units consumed"
        decimal costPerUnit "snapshot"
        decimal costBase
    }
    Wastage {
        int id PK
        date wasteDate
        int itemId FK
        decimal quantity
        string reason
        decimal costBase "snapshot"
    }
    Stocktake {
        int id PK
        date takeDate
        enum status "DRAFT, CONFIRMED"
        datetime confirmedAt
    }
    StocktakeLine {
        int id PK
        int stocktakeId FK "UK with itemId"
        int itemId FK
        decimal bookQty
        decimal countedQty
        decimal diffQty "counted - book"
        decimal costBase "shortfall cost"
    }
    Photo {
        int id PK
        int stocktakeId FK "nullable"
        string storedPath
        string originalName
    }
```

`ExchangeRate` and `SeenWebsiteProduct` have no foreign keys on purpose:
the first is a cache keyed by currency + month, the second is sync
bookkeeping keyed by the website's product id.

## Cardinality in words

- A **supplier** has many purchase orders; every purchase order belongs to
  exactly one supplier.
- A **purchase order** has many purchase lines; every line belongs to one
  order and refers to exactly one **item**.
- A purchase order can have several **receipt files** (multi-page
  receipts); a receipt file belongs to at most one order (none until the
  owner confirms the review).
- An **item** has many aliases, many remembered conversion factors (one per
  supplier + purchase unit), and appears in many purchase, recipe, sale,
  wastage and stocktake lines. It belongs to zero or one subcategory.
- A **product** has one or more **variants** (sizes); each variant has its
  own recipe (**product lines**, one per item).
- A **sale** is one product variant sold on one date; its **sale lines**
  record what was actually consumed, with the cost snapshotted.
- A **stocktake** has one line per counted item and zero or more photos.

## What each table is for

| Model | Purpose |
| --- | --- |
| **Supplier** | A market/vendor (bilingual name, at least one required; type: flower market / supply vendor / online store). Deactivated, never deleted while orders reference it |
| **Subcategory** | Owner-defined grouping of supplies (e.g. ribbon, foam, bags); optional per item |
| **Item** | A purchasable material: category (FLOWER/SUPPLY), **base unit** (stems for flowers; sheet/roll/meter/block/piece/box/pack for supplies), optional low-stock threshold. Deactivated (never deleted) once used |
| **ItemAlias** | Alternative market names for one item (e.g. 卡罗拉 ↔ "Red Rose") — used to auto-match receipt text |
| **ConversionFactor** | Remembered "how many base units one purchase unit is" per **supplier + item + unit**; pre-fills future orders |
| **PurchaseOrder** | One purchase: supplier, purchase date (`@db.Date`), entry time, source (MANUAL/IMPORT/AI), invoice number, currency + rate, fees, totals in original currency **and** USD |
| **PurchaseLine** | One line of an order: raw receipt text and attribute (audit), quantity + purchase unit + factor, net and list price, line total, computed cost per base unit (both currencies) |
| **ReceiptFile** | Uploaded receipt photo/screenshot (stored image + original), extraction status, and the **raw AI JSON**; linked to the order after confirm |
| **ExchangeRate** | Cached official month-start reference rate per currency + month (ECB rates via Frankfurter); fills CNY orders automatically, overridable per order |
| **Product** | A sellable product (bouquet…): bilingual name, display price, website provenance (Shopify id, URL, image, description), archive flags |
| **ProductVariant** | One size of a product (Medium, 9+1, …) with its own price; owns the recipe. Single-size products get a "Standard" variant |
| **ProductLine** | One recipe line: which item and how many **base units** per single sale of the variant |
| **Sale** | One sale: date, product + size, quantity, price, revenue, and a **snapshot of COGS** |
| **SaleLine** | Per-item consumption of a sale (recipe × quantity, adjustable per sale) with the cost snapshot |
| **Wastage** | Items thrown out: date, quantity (base units), reason, cost snapshot |
| **Stocktake** | A physical count (date, DRAFT/CONFIRMED); confirming stores the differences so book stock matches reality |
| **StocktakeLine** | Book vs counted quantity per item, the difference, and the shortfall cost |
| **Photo** | Uploaded images: product hero photo or stocktake reference photos |
| **SeenWebsiteProduct** | Sync bookkeeping: website products not yet tracked, for the "New on website" list |

## Design rules worth knowing

- **Money is decimal-exact**: every amount is a `Decimal` column; floats
  never touch the database. Original-currency values *and* USD values are
  computed at write time, so reports never re-convert.
- **Dates are date-only** (`@db.Date`): monthly grouping can never drift by
  time zone. `createdAt` keeps the exact entry time separately.
- **Deletes are disciplined**: rows with history (items, suppliers,
  products) are deactivated/archived, never deleted; foreign keys are
  `Restrict` (the API returns a friendly "already used" error) or `Cascade`
  (an order's lines and receipt links go with the order).
- **The formula sheet** for everything computed on these tables lives in
  [CALCULATIONS.md](CALCULATIONS.md).
