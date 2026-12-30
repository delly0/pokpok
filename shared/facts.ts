// Facts the forecasting model needs about a product, worked out from data the scraper already has, so nobody
// types them in. Pure functions with no network, so they are testable offline. Each returns a value plus how
// sure it is; a missing fact makes the model widen its range or step aside, never ask a person.
import { daysBetween, median } from "./text";

export type Sure = "high" | "low";

// --- Pack count -----------------------------------------------------------------------------------------------

// Usual pack counts when a shop does not say. Eras differ a little, so these are only the fallback.
const TYPICAL_PACKS: Record<string, number> = {
  "Booster Box": 36,
  "Half Booster Box": 18,
  "Elite Trainer Box": 9,
  "Booster Bundle": 6,
  "Ultra Premium Collection": 16,
  "Build & Battle": 4,
  "Booster Pack": 1,
};

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// "36 packs", "9 booster packs", "Three-Booster Blister", "(4 Packs)". The largest plausible number wins,
// because "Booster Box (36 Packs)" may also mention "1 promo card pack".
export function packCount(text: string, kind: string): { packs: number; sure: Sure } | null {
  const t = text.toLowerCase().replace(/<[^>]+>/g, " ");
  const found: number[] = [];
  const re = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)[\s-]*(?:x[\s-]*)?(?:pokemon\s+|pokémon\s+)?(?:tcg\s+)?(?:booster\s+packs?|packs?|boosters?)\b/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const n = WORDS[m[1]] ?? Number(m[1]);
    if (n >= 1 && n <= 60) found.push(n);
  }
  if (found.length) return { packs: Math.max(...found), sure: "high" };
  const typical = TYPICAL_PACKS[kind];
  return typical ? { packs: typical, sure: "low" } : null;
}

// --- Recommended price ------------------------------------------------------------------------------------------

// The AU recommended price is the median of the first price each shop listed. The median ignores one shop
// that opened far too high (EB Games' first 30th Celebration preorder prices were about double the others).
export function australianRrp(firstPrices: number[]): { rrp: number; shops: number; sure: Sure } | null {
  const prices = firstPrices.filter((p) => Number.isFinite(p) && p > 0);
  if (!prices.length) return null;
  return { rrp: Math.round(median(prices) * 100) / 100, shops: prices.length, sure: prices.length >= 3 ? "high" : "low" };
}

// --- Release date -----------------------------------------------------------------------------------------------

// TCGCSV's date wins. Only when most shops agree with each other on a different date (more than a week away)
// is the shops' median used. A set with no date at all gets the day it was first seen, marked low.
export function releaseDate(tcgcsv: string | undefined, shopDates: string[], firstSeen: string): { date: string; sure: Sure } {
  const dates = shopDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const shopMid = dates.length ? dates[dates.length >> 1] : undefined;
  if (tcgcsv && tcgcsv !== "1990-01-01") {
    if (shopMid && dates.length >= 3) {
      const agree = dates.filter((d) => Math.abs(daysBetween(d, shopMid)) <= 3).length;
      if (agree >= Math.ceil(dates.length * 0.6) && Math.abs(daysBetween(tcgcsv, shopMid)) > 7) return { date: shopMid, sure: "low" };
    }
    return { date: tcgcsv, sure: "high" };
  }
  if (shopMid) return { date: shopMid, sure: dates.length >= 2 ? "high" : "low" };
  return { date: firstSeen, sure: "low" };
}

// --- Special release --------------------------------------------------------------------------------------------

const SPECIAL_WORDS = /\b(pok[eé]mon center|premium|anniversary|celebration|collector|exclusive|promo box|special box|surprise box|first partner|battle academy)\b/i;

// Special products are a different kind of price history: a few sales set the price. They are flagged when the
// name says so, or when very few shops ever stocked them. Flagged products get analogs only, not a forecast.
export function isSpecial(p: { name: string; kind: string; shopsEverStocking: number; shopsTracked: number; setKind?: string }): { special: boolean; why: string[] } {
  const why: string[] = [];
  if (SPECIAL_WORDS.test(p.name)) why.push("name");
  if (p.setKind === "special" || p.setKind === "promo") why.push("set");
  const thin = p.shopsTracked > 0 && p.shopsEverStocking / p.shopsTracked < 0.2;
  if (thin && !["Booster Pack", "Booster Box", "Elite Trainer Box"].includes(p.kind)) why.push("thin stock");
  return { special: why.includes("name") || why.length >= 2, why };
}

// --- Out of print -----------------------------------------------------------------------------------------------

// Days is the stock history, oldest first, one entry a day: how many shops had it in stock.
// Out of print = in stock at no more than one shop for 30 days running, after having been at three or more.
export function outOfPrint(days: { d: string; shopsInStock: number }[]): { oop: boolean; since?: string } {
  const peak = Math.max(0, ...days.map((x) => x.shopsInStock));
  if (peak < 3) return { oop: false };
  let run = 0;
  let start: string | undefined;
  for (const x of days) {
    if (x.shopsInStock <= 1) {
      start ??= x.d;
      run++;
    } else {
      run = 0;
      start = undefined;
    }
  }
  return run >= 30 ? { oop: true, since: start } : { oop: false };
}

// --- Reprints ---------------------------------------------------------------------------------------------------

// A reprint shows up as a second TCGplayer product with the same name in the same set, or as a restock of a
// product that had been out of stock, together with a price drop.
export function reprintFromProducts(products: { productId: number; name: string }[]): string[] {
  const seen = new Map<string, number>();
  for (const p of products) {
    const key = p.name.toLowerCase().replace(/\s+/g, " ").trim();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([k]) => k);
}

export function reprintFromStock(days: { d: string; shopsInStock: number; avg: number }[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < days.length; i++) {
    const before = days.slice(Math.max(0, i - 14), i);
    const wasOut = before.length > 0 && Math.max(...before.map((x) => x.shopsInStock)) <= 1;
    const priorAvg = before.length ? median(before.map((x) => x.avg)) : NaN;
    if (wasOut && days[i].shopsInStock >= 3 && days[i].avg < priorAvg * 0.9) out.push(days[i].d);
  }
  return out;
}

// --- Rarity structure -------------------------------------------------------------------------------------------

// Card numbers past the printed set size are secret rares (Team Rocket's Dark Raichu is 83/82).
export function rarityStructure(cards: { number: string; rarity: string; usd: number | null }[]): {
  setSize: number | null;
  byRarity: Record<string, number>;
  secretCount: number;
  top5Share: number | null;
} {
  const byRarity: Record<string, number> = {};
  let setSize: number | null = null;
  let secretCount = 0;
  for (const c of cards) {
    byRarity[c.rarity] = (byRarity[c.rarity] ?? 0) + 1;
    const m = /^\s*([A-Za-z]*)(\d+)\s*\/\s*([A-Za-z]*)(\d+)/.exec(c.number);
    if (m) {
      const size = Number(m[4]);
      setSize = setSize === null ? size : Math.max(setSize, size);
      if (Number(m[2]) > size) secretCount++;
    }
  }
  const values = cards.map((c) => c.usd ?? 0).sort((a, b) => b - a);
  const total = values.reduce((a, b) => a + b, 0);
  const top5 = values.slice(0, 5).reduce((a, b) => a + b, 0);
  return { setSize, byRarity, secretCount, top5Share: total > 0 ? Math.round((top5 / total) * 1000) / 1000 : null };
}

// --- All facts for one item, in one call ------------------------------------------------------------------------

export type FirstPrice = { shopId: string; price: number; d: string };

export type ItemFacts = {
  packs: number | null;
  packsSure: Sure | null;
  rrp: number | null;
  rrpShops: number;
  rrpSure: Sure | null;
  firstPrices: FirstPrice[];
  releaseDate: string;
  releaseSure: Sure;
  special: boolean;
  specialWhy: string[];
  oop: boolean;
  oopSince?: string;
  reprints: string[];
  firstSeen: string;
};

// Called once a day after the shop run. `previous` is what was stored yesterday, so a shop's first price is
// remembered and never overwritten by later (possibly cheaper or dearer) prices.
export function deriveItemFacts(input: {
  today: string;
  name: string;
  kind: string;
  titles: string[];
  offers: { shopId: string; price: number; releaseDate?: string }[];
  history: { d: string; avg: number; shops: number }[];
  setReleaseDate?: string;
  setKind?: string;
  shopsTracked: number;
  previous?: Pick<ItemFacts, "firstPrices" | "firstSeen"> | null;
}): ItemFacts {
  const firstPrices = [...(input.previous?.firstPrices ?? [])];
  for (const o of input.offers) {
    if (!firstPrices.some((f) => f.shopId === o.shopId)) firstPrices.push({ shopId: o.shopId, price: o.price, d: input.today });
  }
  const rrp = australianRrp(firstPrices.map((f) => f.price));
  const packs = packCount(input.titles.join(" "), input.kind);
  const release = releaseDate(
    input.setReleaseDate,
    input.offers.map((o) => o.releaseDate).filter((d): d is string => Boolean(d)),
    input.previous?.firstSeen ?? input.today,
  );
  const everStocking = new Set(firstPrices.map((f) => f.shopId)).size;
  const special = isSpecial({ name: input.name, kind: input.kind, shopsEverStocking: everStocking, shopsTracked: input.shopsTracked, setKind: input.setKind });
  const stock = input.history.map((h) => ({ d: h.d, shopsInStock: h.shops }));
  const oop = outOfPrint(stock);
  return {
    packs: packs?.packs ?? null,
    packsSure: packs?.sure ?? null,
    rrp: rrp?.rrp ?? null,
    rrpShops: rrp?.shops ?? 0,
    rrpSure: rrp?.sure ?? null,
    firstPrices,
    releaseDate: release.date,
    releaseSure: release.sure,
    special: special.special,
    specialWhy: special.why,
    oop: oop.oop,
    ...(oop.since ? { oopSince: oop.since } : {}),
    reprints: reprintFromStock(input.history.map((h) => ({ d: h.d, shopsInStock: h.shops, avg: h.avg }))),
    firstSeen: input.previous?.firstSeen ?? input.today,
  };
}
