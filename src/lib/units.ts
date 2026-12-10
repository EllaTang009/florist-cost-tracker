import type { ItemCategory, Unit } from "@prisma/client";

// Which purchase units make sense per item category. Flowers are bought by
// bunch/box/pack (or directly by stem); supplies by their trade units.
export const FLOWER_PURCHASE_UNITS: Unit[] = ["STEM", "BUNCH", "BOX", "PACK"];
export const SUPPLY_PURCHASE_UNITS: Unit[] = [
  "SHEET",
  "ROLL",
  "METER",
  "BLOCK",
  "PIECE",
  "PACK",
  "BOX",
];
export const SUPPLY_BASE_UNITS: Unit[] = [
  "SHEET",
  "ROLL",
  "METER",
  "BLOCK",
  "PIECE",
  "PACK",
  "BOX",
];

export function purchaseUnitsFor(category: ItemCategory): Unit[] {
  return category === "FLOWER" ? [...FLOWER_PURCHASE_UNITS] : [...SUPPLY_PURCHASE_UNITS];
}

export function baseUnitsFor(category: ItemCategory): Unit[] {
  return category === "FLOWER" ? ["STEM"] : [...SUPPLY_BASE_UNITS];
}

// A factor is only needed when the purchase unit differs from the base unit.
export function needsConversion(purchaseUnit: Unit, baseUnit: Unit): boolean {
  return purchaseUnit !== baseUnit;
}
