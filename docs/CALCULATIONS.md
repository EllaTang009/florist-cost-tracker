# How every cost number is calculated

All arithmetic uses **decimal math** (decimal.js, half-up rounding) — never
floating-point chains. Money is stored at 2 decimals, cost per base unit at
4, quantities at 3. Everything below is computed **once, at save time**, by
`src/lib/purchase-math.ts` and stored on the order/lines — reports only
aggregate stored numbers, so a report never depends on today's rates.

## Line formulas

For each purchase line (price is per **purchase unit** — per bunch, per
pack — never per stem):

```
lineTotal            = quantity × unitPrice        (order currency; or the
                                                    line total printed on the receipt)
lineTotalBase        = lineTotal × exchangeRate    (USD)
baseQuantity         = quantity × conversionFactor (e.g. 3 BUNCH × 20 = 60 STEM)
costPerBaseUnitBase  = lineTotalBase ÷ baseQuantity
```

The conversion factor is how many base units one purchase unit holds
(20 stems per bunch). Buying in the base unit already? Factor = 1 and the
factor field disappears. USD orders are not converted at all (rate = 1).

## Order total

```
subtotalBase  = Σ lineTotalBase
totalBase     = subtotalBase + deliveryFeeBase + otherFeeBase
```

Delivery and other fees are reported as a separate "Fees" bucket — they are
never spread into per-item costs.

## Worked example 1 — local USD flower purchase (no conversion)

> Invoice line: **2 bunches × $40.50**, 20 stems per bunch, rate = 1

| step | formula | result |
|---|---|---|
| lineTotal | 2 × 40.50 | **$81.00** |
| lineTotalBase | 81.00 × 1 | **$81.00** |
| baseQuantity | 2 × 20 | **40 stems** |
| cost per stem | 81.00 ÷ 40 | **$2.0250** → shown as $2.03 |

The app stores $2.0250 (4 decimals) and *displays* $2.03 (2 decimals).

## Worked example 2 — Taobao CNY supply purchase (converted)

> 5 packs of Korean wrapping paper × ¥16.00, 100 sheets per pack,
> shipping ¥10.00, purchase date Dec 8 2026, month-start rate
> **0.140800** (1 CNY = $0.1408)

| step | formula | result |
|---|---|---|
| lineTotal | 5 × 16.00 | **¥80.00** (kept as-is) |
| lineTotalBase | 80.00 × 0.1408 | **$11.26** |
| baseQuantity | 5 × 100 | **500 sheets** |
| cost per sheet | 11.26 ÷ 500 | **$0.0225** → ¥0.16/sheet in orig. currency |
| shipping in USD | 10.00 × 0.1408 | **$1.41** (Fees bucket) |
| order total | 11.26 + 1.41 | **$12.67** |

## Where the exchange rate comes from

- **USD orders**: rate is fixed at 1 — no rate field, nothing fetched.
- **CNY orders**: the app uses the **official reference rate of the first
  day of the purchase month** (European Central Bank rates via the free
  Frankfurter API; if the 1st is a weekend/holiday, the most recent earlier
  publication is used — its date is stored as `rateDate`).
- The rate is fetched on the server and **cached per currency + month** in
  the `exchange_rates` table, so every order in the same month uses the
  same rate and the API is called at most once per currency per month.
  Seeded demo rates live in the same table with source `seed`.
- The owner can **override** the rate (e.g. to match the actual card
  charge); the order then stores `rateSource = "manual"` and shows a
  "manual rate" label. Orders saved with the automatic rate store
  `rateSource = "auto"` plus the rate's publication date.
- If the rate API is unreachable, the app falls back to the most recent
  cached rate and shows a bilingual warning asking the owner to double-check
  it — saving is never blocked.

## Stock: quantities and weighted average cost

Book stock and the average cost per base unit are **derived from the
movement tables on every read** (`src/lib/stock.ts`) — there is no stock
counter to keep in sync:

```
stock   = purchased − sold − wasted + stocktake adjustments (confirmed counts)
avgCost = Σ lineTotalBase ÷ Σ baseQuantity     (over ALL purchases of the item)
stock value = stock × avgCost
```

- **Only purchases move the average.** Selling or wasting consumes stock at
  the current average but does not change it.
- **Snapshots freeze the cost.** Each sale line stores `costPerUnit` +
  `costBase` at record time; a cheaper bouquet bought next month never
  rewrites the COGS of last month's sale. Wastage and stocktake lines are
  snapshotted the same way.
- Items that were never purchased have average cost 0 — their sale COGS
  snapshot is $0 until the first purchase lands. This overstates the
  profit of such a sale, so the products page flags unpriced ingredients
  ("cost incomplete"); the fix is to enter the missing purchase.
- **Negative stock is allowed and highlighted** (red on the stock page, a
  warning after saving a sale). It usually means a purchase was not
  recorded; no purchase is silently invented.
- Each item can carry a **low-stock threshold** (in base units); the stock
  page highlights items at or below it.

### Worked example 3 — weighted average cost

> Red roses: buy 1 (bunch of 20) for $30.00 → 20 stems at $1.50.
> Buy another bunch of 20 for $38.00 → 20 stems at $1.90.

| step | formula | result |
|---|---|---|
| avg after 1st purchase | 30.00 ÷ 20 | **$1.50/stem** |
| avg after 2nd purchase | (30.00 + 38.00) ÷ (20 + 20) | **$1.70/stem** |
| sell a bouquet using 11 stems | COGS snapshot 11 × 1.70 | **$18.70** |
| stock after the sale | 40 − 11 | **29 stems**, avg still $1.70 |

The bouquet's recipe cost on the products page uses the *current* average
($1.70); the sale's recorded COGS ($18.70) stays $18.70 forever.

### Why this averaging method, and its limits

The average is a **cumulative weighted average** over all purchases of the
item (weighted by quantity, so a large cheap purchase counts more than a
small expensive one). It was chosen because it is simple, transparent (the
tooltip can say exactly which purchases it comes from) and needs no stock
counters.

Known limitation, documented on purpose: because the average covers *all*
past purchases, a price from months ago still has some influence. For
fresh-cut flowers, which are sold or wasted within about a week, a better
method is a **moving average over the stock on hand** or **first-in,
first-out by purchase batch**, combined with shelf-life tracking — so the
cost reflects this week's flowers and unsold stems become wastage at their
own batch cost. Both are listed as future work in the README. Until then,
recording wastage promptly is what keeps the cost realistic: the real cost
of a flower is what was spent divided by the stems actually **sold**, e.g.
100 stems bought for $150, 80 sold and 20 wasted → $1.50 per stem bought,
but **$1.875 per stem sold** (wastage rate 20%).

### Worked example 4 — CNY purchase in the average

> Satin ribbon: 4 rolls × ¥28.00, 25 m per roll, rate 0.1398 →
> lineTotalBase = 112.00 × 0.1398 = **$15.66**, baseQuantity = 100 m →
> $0.1566/m. Buying a 5th roll at ¥30.00 (rate 0.1398 → $4.19):
> avg = (15.66 + 4.19) ÷ 125 = **$0.1588/m**.

## Products, sales, wastage, stocktake

- **Recipe cost** = Σ (quantity × item's current avgCost). Each recipe
  line is shown as `quantity × avgCost = line cost`, and tapping the unit
  cost shows where it comes from (number of purchases, last purchase date
  and supplier). If some ingredients have never been purchased, the app
  shows a **partial cost** and lists the unpriced items; the margin stays
  empty, because a margin on a partial cost would overstate profit.
  Margin = variant price − recipe cost.
- **Sales** record the product, quantity and actual price (prefilled with
  the default). Materials consumed = recipe × quantity, editable per sale.
  Revenue and COGS are snapshotted at save time.
- **Wastage** records date, item, quantity (base units) and reason; its
  cost (quantity × current avg) is a separate "Wastage" figure in reports.
- **Stocktake**: start a count (book quantity prefilled), enter counted
  quantities, optionally attach photos, save a draft, then confirm.
  Confirming snapshots book vs counted, stores the diff and prices
  shortfalls (`diff < 0 → cost = −diff × avg`) as **Stocktake loss** — a
  separate reports figure, distinct from wastage. Book stock is corrected
  by the confirmed diffs. Confirmed counts are locked; drafts can be
  edited or discarded.

## Reports

Reports (`/reports`) aggregate the **stored base-currency amounts**
(`lineTotalBase`, `totalBase`) over the **purchase date** window, so:

- per-item quantity = Σ `baseQuantity` (real stems/sheets, across all orders),
- per-item average = total spend ÷ total quantity,
- CNY columns show the original-currency amounts (`lineTotal`,
  `deliveryFee`) of CNY orders for reference,
- the dashboard's "vs last month" % = (this month − last month) ÷ last month.

Sales-side figures (revenue, COGS, wastage cost, stocktake loss, per-product
profit) aggregate the **snapshotted** amounts over their own date columns
(`saleDate`, `wasteDate`, `takeDate`), so they stay stable when new
purchases change today's averages.
