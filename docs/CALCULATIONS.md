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

## Reports

Reports (`/reports`) aggregate the **stored base-currency amounts**
(`lineTotalBase`, `totalBase`) over the **purchase date** window, so:

- per-item quantity = Σ `baseQuantity` (real stems/sheets, across all orders),
- per-item average = total spend ÷ total quantity,
- CNY columns show the original-currency amounts (`lineTotal`,
  `deliveryFee`) of CNY orders for reference,
- the dashboard's "vs last month" % = (this month − last month) ÷ last month.
