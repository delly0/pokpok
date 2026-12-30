// What each pack costs across the things you can buy in one set. Pure, so it is testable offline.
import { packCount } from "./facts";
import { delivered } from "./shipping";

export type ValueOffer = {
  itemKey: string;
  kind: string;
  name: string;
  title: string;
  shopId: string;
  retailer: string;
  url: string;
  price: number;
  status: "selling" | "preorder" | "out_of_stock";
};

export type ValueRow = ValueOffer & {
  packs: number;
  assumed: boolean; // the shop's title does not say how many packs, so the usual number for this kind is used
  cost: number; // shelf price, or delivered price when postage is included
  perPack: number;
  extras: number | null; // what the non-pack contents cost you; null for packs-only products
};

// Products that hold nothing but packs. The cheapest of these is what a pack costs on its own.
const PACKS_ONLY = new Set(["Booster Pack", "Booster Bundle", "Booster Box"]);

const round2 = (n: number) => Math.round(n * 100) / 100;

// Packs in one listing. Read from that listing's own title, because an 18 pack half box and a 36 pack box
// are filed as the same item.
export function offerPacks(title: string, kind: string, lang: "en" | "ja"): { packs: number; assumed: boolean } | null {
  const found = packCount(title, kind);
  if (found?.sure === "high") return { packs: found.packs, assumed: false };
  if (/\bhalf\b/i.test(title)) return kind === "Booster Box" && lang === "en" ? { packs: 18, assumed: true } : null;
  if (kind === "Booster Pack") return { packs: 1, assumed: false };
  // The usual counts are for English products. Japanese boxes and Pokémon Center boxes differ, so no guess.
  if (!found || lang === "ja" || /pok[eé]mon cent(er|re)/i.test(title)) return null;
  return { packs: found.packs, assumed: true };
}

// One row per product and pack count, at the cheapest shop you can buy it from now, best price per pack first.
export function packValue(offers: ValueOffer[], lang: "en" | "ja", postage = false): ValueRow[] {
  const best = new Map<string, ValueRow>();
  for (const o of offers) {
    if (o.status === "out_of_stock") continue;
    const count = offerPacks(o.title, o.kind, lang);
    if (!count) continue;
    const cost = postage ? delivered(o.shopId, o.price) : o.price;
    const key = `${o.itemKey}|${count.packs}`;
    const have = best.get(key);
    if (have && (have.cost < cost || (have.cost === cost && !have.assumed))) continue;
    best.set(key, { ...o, ...count, cost, perPack: cost / count.packs, extras: null });
  }
  const rows = [...best.values()];
  const loose = Math.min(...rows.filter((r) => PACKS_ONLY.has(r.kind)).map((r) => r.perPack));
  for (const r of rows) {
    if (!PACKS_ONLY.has(r.kind) && Number.isFinite(loose)) r.extras = round2(r.cost - r.packs * loose);
    r.perPack = round2(r.perPack);
  }
  return rows.sort((a, b) => a.perPack - b.perPack || a.cost - b.cost);
}
