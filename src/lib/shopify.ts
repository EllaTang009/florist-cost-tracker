// Website catalog sync (Shopify public products.json — no API key).
//
//   GET {SHOP_URL}/products.json?limit=250&page=N   until an empty page
//
// Mapping rules:
//   - title "Blush Serenity｜粉霞玫瑰" → nameEn "Blush Serenity" +
//     nameZh "粉霞玫瑰" (the part after "｜"); a title without "｜" is
//     English-only
//   - body_html → plain text (tags stripped, entities decoded)
//   - images[0].src → imageUrl (displayed directly, never copied)
//   - variants keep their Shopify id, title, price, compare-at price and
//     availability; a single "Default Title" variant becomes "Standard"
//
// Sync semantics (see syncWebsiteProducts):
//   - tracked products are updated in place (names, image, description,
//     variant prices); variants missing from the website are archived
//   - whole products missing from the website are archived (never deleted —
//     they may have sales history)
//   - selected catalog entries are imported as new tracked products
//   - untracked catalog products are remembered (seen_website_products) so
//     they can be offered under "New on website" exactly once until
//     imported or dismissed
//   - if the website is unreachable the sync throws before touching any
//     data, so existing rows are never half-updated
import { ApiError } from "@/lib/api";
import type { Prisma, PrismaClient } from "@prisma/client";

export const DEFAULT_SHOP_URL = "https://1stbouquet.com";

export function shopUrl(): string {
  const raw = process.env.SHOP_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : DEFAULT_SHOP_URL;
}

type RawVariant = {
  id: number | string;
  title?: string | null;
  price?: string | null;
  compare_at_price?: string | null;
  available?: boolean | null;
};

type RawProduct = {
  id: number | string;
  title?: string | null;
  handle?: string | null;
  body_html?: string | null;
  images?: { src?: string | null }[] | null;
  variants?: RawVariant[] | null;
};

export type ShopVariant = {
  shopifyVariantId: string;
  title: string;
  price: number;
  compareAtPrice: number | null;
  available: boolean;
};

export type ShopCatalogEntry = {
  shopifyId: string;
  handle: string;
  productUrl: string;
  nameEn: string | null;
  nameZh: string | null;
  imageUrl: string | null;
  description: string | null;
  variants: ShopVariant[];
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
};

// body_html → plain text: tags removed, entities decoded, whitespace squeezed
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&([a-z#0-9]+);/gi, (m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? m)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return text || null;
}

const HAS_CJK = /[\u3400-\u4dbf\u4e00-\u9fff]/;

// "Blush Serenity｜粉霞玫瑰" → { nameEn: "Blush Serenity", nameZh: "粉霞玫瑰" }.
// The part after "｜" is the Chinese name only when it actually contains
// CJK; otherwise the whole title is English. A CJK parenthetical in the
// English part — "Sarah Peony Bloom（莎拉芍药）｜May Limited" — is pulled
// out into the Chinese name as well.
export function splitTitle(title: string | null | undefined): { nameEn: string | null; nameZh: string | null } {
  if (!title) return { nameEn: null, nameZh: null };
  const idx = title.indexOf("｜") >= 0 ? title.indexOf("｜") : title.indexOf("|");
  const left = idx >= 0 ? title.slice(0, idx) : title;
  const right = idx >= 0 ? title.slice(idx + 1) : "";

  const parenZh = [...left.matchAll(/[（(]([^（）)]*)[）)]/g)]
    .map((m) => m[1].trim())
    .find((s) => HAS_CJK.test(s));
  const leftClean = left.replace(/[（(][^（）)]*[）)]/g, " ").replace(/\s+/g, " ").trim();

  if (HAS_CJK.test(right)) {
    return { nameEn: leftClean || null, nameZh: right.trim() || null };
  }
  const nameEn = [leftClean, right.trim()].filter(Boolean).join(" ").trim();
  return { nameEn: nameEn || null, nameZh: parenZh ?? null };
}

export function mapCatalogProduct(raw: RawProduct, base: string): ShopCatalogEntry | null {
  if (raw.id == null || raw.id === "") return null;
  const { nameEn, nameZh } = splitTitle(raw.title);
  const variants: ShopVariant[] = (raw.variants ?? []).map((v) => ({
    shopifyVariantId: String(v.id),
    // single-variant products carry the placeholder "Default Title"
    title: v.title && v.title !== "Default Title" ? v.title.trim() : "Standard",
    price: Number(v.price ?? 0),
    compareAtPrice: v.compare_at_price != null && v.compare_at_price !== "" ? Number(v.compare_at_price) : null,
    available: v.available !== false,
  }));
  return {
    shopifyId: String(raw.id),
    handle: raw.handle ?? "",
    productUrl: raw.handle ? `${base}/products/${raw.handle}` : base,
    nameEn,
    nameZh,
    imageUrl: raw.images?.[0]?.src ?? null,
    description: htmlToText(raw.body_html),
    variants,
  };
}

// Read every page of the catalog; a page shorter than the limit means we
// are done. Any network/HTTP failure throws SHOP_UNREACHABLE — the caller
// keeps the existing data (the sync never half-applies).
export async function fetchCatalog(fetchImpl: typeof fetch = fetch, limit = 250): Promise<ShopCatalogEntry[]> {
  const base = shopUrl();
  const out: ShopCatalogEntry[] = [];
  for (let page = 1; page <= 20; page++) {
    let res: Response;
    try {
      res = await fetchImpl(`${base}/products.json?limit=${limit}&page=${page}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ApiError(502, "SHOP_UNREACHABLE", { url: base });
    }
    if (!res.ok) throw new ApiError(502, "SHOP_UNREACHABLE", { url: base });
    let body: { products?: RawProduct[] };
    try {
      body = await res.json();
    } catch {
      throw new ApiError(502, "SHOP_UNREACHABLE", { url: base });
    }
    const products = body.products ?? [];
    for (const raw of products) {
      const entry = mapCatalogProduct(raw, base);
      if (entry) out.push(entry);
    }
    if (products.length < limit) break;
  }
  return out;
}

export type SyncResult = {
  shopUrl: string;
  updated: number;
  imported: number;
  archived: number;
  lastSyncedAt: string | null;
  newOnWebsite: ShopCatalogEntry[];
};

type VariantSyncState = {
  id: number;
  shopifyVariantId: string | null;
  title: string;
  price: Prisma.Decimal | string | number;
  isActive: boolean;
};

// Shared sync for routes and tests. `ids` = Shopify product ids selected for
// import; `fetchImpl` injectable so tests never touch the network; a small
// `pageLimit` exercises pagination in tests.
export async function syncWebsiteProducts(
  db: PrismaClient,
  opts: { ids?: string[]; fetchImpl?: typeof fetch; pageLimit?: number } = {}
): Promise<SyncResult> {
  const base = shopUrl();
  const catalog = await fetchCatalog(opts.fetchImpl ?? fetch, opts.pageLimit);
  const byId = new Map(catalog.map((c) => [c.shopifyId, c]));

  const tracked = await db.product.findMany({
    where: { shopifyId: { not: null } },
    include: { variants: true },
  });
  const trackedIds = new Set(tracked.map((p) => p.shopifyId as string));
  let updated = 0;
  let imported = 0;
  let archived = 0;
  let lastSyncedAt: Date | null = null;

  // 1. update tracked products; archive those gone from the website
  for (const p of tracked) {
    const entry = byId.get(p.shopifyId as string);
    if (!entry) {
      // gone from the website → archived (by the website), never deleted
      await db.product.update({
        where: { id: p.id },
        data: {
          isActive: false,
          archivedByWebsite: true,
          variants: { updateMany: { where: { isActive: true }, data: { isActive: false } } },
        },
      });
      archived++;
      continue;
    }
    await db.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: p.id },
        data: {
          nameEn: entry.nameEn,
          nameZh: entry.nameZh,
          productUrl: entry.productUrl,
          handle: entry.handle,
          imageUrl: entry.imageUrl,
          description: entry.description,
          ...(entry.variants.length
            ? { defaultPrice: Math.min(...entry.variants.map((v) => v.price)).toFixed(2) }
            : {}),
          lastSyncedAt: new Date(),
          // the website archived it earlier and it is back → track it again.
          // An owner-archived product (stop tracking) is left archived.
          ...(p.archivedByWebsite ? { isActive: true, archivedByWebsite: false } : {}),
        },
      });
      // upsert every website variant by its Shopify id; archive local
      // variants that no longer exist on the website
      const siteVariantIds = new Set(entry.variants.map((v) => v.shopifyVariantId));
      for (const v of entry.variants) {
        const existing = p.variants.find((pv: VariantSyncState) => pv.shopifyVariantId === v.shopifyVariantId);
        const data = {
          title: v.title,
          price: v.price.toFixed(2),
          compareAtPrice: v.compareAtPrice != null ? v.compareAtPrice.toFixed(2) : null,
          available: v.available,
          isActive: true,
        };
        if (existing) {
          await tx.productVariant.update({ where: { id: existing.id }, data });
        } else {
          await tx.productVariant.create({ data: { ...data, productId: p.id, shopifyVariantId: v.shopifyVariantId } });
        }
      }
      await tx.productVariant.updateMany({
        where: { productId: p.id, isActive: true, shopifyVariantId: { notIn: [...siteVariantIds] } },
        data: { isActive: false },
      });
    });
    updated++;
    lastSyncedAt = new Date();
  }

  // 2. import the selected entries (skip ones already tracked)
  const now = new Date();
  const importedIds: string[] = [];
  for (const id of opts.ids ?? []) {
    const entry = byId.get(id);
    if (!entry || trackedIds.has(id)) continue;
    const prices = entry.variants.map((v) => v.price);
    await db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          nameEn: entry.nameEn,
          nameZh: entry.nameZh,
          defaultPrice: (prices.length ? Math.min(...prices) : 0).toFixed(2),
          isActive: true,
          shopifyId: entry.shopifyId,
          handle: entry.handle,
          productUrl: entry.productUrl,
          imageUrl: entry.imageUrl,
          description: entry.description,
          lastSyncedAt: now,
          variants: {
            create: entry.variants.map((v) => ({
              shopifyVariantId: v.shopifyVariantId,
              title: v.title,
              price: v.price.toFixed(2),
              compareAtPrice: v.compareAtPrice != null ? v.compareAtPrice.toFixed(2) : null,
              available: v.available,
            })),
          },
        },
      });
      // seen row: importing a remembered entry retires it from "new"
      await tx.seenWebsiteProduct.deleteMany({ where: { shopifyId: entry.shopifyId } });
      return product;
    });
    importedIds.push(id);
    imported++;
  }
  // freshly imported ids are tracked now — they must not reappear as "new"
  for (const id of importedIds) trackedIds.add(id);

  // 3. remember untracked catalog products; refresh stored snapshots so
  //    prices stay current. The FIRST sync only establishes the baseline:
  //    everything already on the website is recorded as "known" (dismissed
  //    at birth) — "New on website" then flags only products that ARRIVE
  //    later. The initial wanted products are picked in the selection list.
  const seen = await db.seenWebsiteProduct.findMany();
  const seenIds = new Set(seen.map((s) => s.shopifyId));
  const firstSync = seen.length === 0;
  for (const entry of catalog) {
    if (trackedIds.has(entry.shopifyId)) continue;
    if (seenIds.has(entry.shopifyId)) {
      await db.seenWebsiteProduct.update({
        where: { shopifyId: entry.shopifyId },
        data: { data: entry },
      });
      continue;
    }
    await db.seenWebsiteProduct.create({
      data: { shopifyId: entry.shopifyId, data: entry, dismissedAt: firstSync ? new Date() : null },
    });
  }

  // the result reports the FRESH arrivals (not seen before); on the first
  // sync everything is baseline-known, so nothing is "new"
  const newOnWebsite = firstSync
    ? []
    : catalog.filter((c) => !trackedIds.has(c.shopifyId) && !seenIds.has(c.shopifyId));

  return {
    shopUrl: base,
    updated,
    imported,
    archived,
    lastSyncedAt: (lastSyncedAt ?? (await maxLastSynced(db)))?.toISOString() ?? null,
    newOnWebsite,
  };
}

export async function maxLastSynced(db: PrismaClient): Promise<Date | null> {
  const agg = await db.product.aggregate({ _max: { lastSyncedAt: true } });
  return agg._max.lastSyncedAt;
}

// The persistent "New on website" list: remembered catalog entries that are
// still untracked and not dismissed (their stored snapshot keeps title,
// image, variants and prices — no website round-trip to render it).
export async function listNewOnWebsite(db: PrismaClient): Promise<ShopCatalogEntry[]> {
  const seen = await db.seenWebsiteProduct.findMany({ where: { dismissedAt: null } });
  const trackedIds = new Set(
    (await db.product.findMany({ where: { shopifyId: { not: null } }, select: { shopifyId: true } })).map(
      (p) => p.shopifyId as string
    )
  );
  return seen
    .filter((s) => !trackedIds.has(s.shopifyId))
    .map((s) => s.data as unknown as ShopCatalogEntry);
}

export async function dismissNewOnWebsite(db: PrismaClient, shopifyId: string): Promise<void> {
  await db.seenWebsiteProduct.updateMany({
    where: { shopifyId, dismissedAt: null },
    data: { dismissedAt: new Date() },
  });
}
