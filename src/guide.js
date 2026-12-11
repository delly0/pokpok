// Buying guide maths: is a box worth opening, what are a set's best cards, is the price normal, open / keep / sell.
// Everything here is an estimate from public data. Pure functions, tested in scripts/test-scrape.mjs.

import { RETAIL } from "./retail.js";

export const PACKS = { "Elite Trainer Box": 9, "Booster Bundle": 6, "Booster Box": 36, "Booster Pack": 1 };
export const OPENABLE = Object.keys(PACKS);
export const MIN_CARD_VALUE = 1; // cards worth under A$1 are counted as nothing: nobody pays for them one by one

// Rough chance that a modern pack (Scarlet & Violet / Mega Evolution era) holds one card of each type.
// Community estimates: the real rates are not published, and they differ a little from set to set.
export const HIT_RATE = {
  "Double Rare": 0.15,
  "Ultra Rare": 0.06,
  "Illustration Rare": 0.1,
  "Special Illustration Rare": 0.013,
  "Hyper Rare": 0.008,
  "Mega Hyper Rare": 0.008,
};
const SLOTS = { Common: 4, Uncommon: 3 }; // cards per pack
const RARE_SLOT = 1; // the "rare" slot, which is a hit above or a plain Rare otherwise

const tierValue = (cards) => (cards.length ? cards.reduce((s, c) => s + (c[3] >= MIN_CARD_VALUE ? c[3] : 0), 0) / cards.length : 0);

// Expected card value of one pack from a set's card list: [[name, number, rarity, aud|null], ...]
export function packEV(list) {
  if (!list || list.length < 30) return null;
  const priced = list.filter((c) => typeof c[3] === "number");
  if (priced.length < list.length * 0.6) return null;
  const by = (r) => priced.filter((c) => c[2] === r);
  const hits = Object.entries(HIT_RATE).map(([r, rate]) => ({ rarity: r, rate, avg: tierValue(by(r)), n: by(r).length })).filter((h) => h.n);
  const hitRate = hits.reduce((s, h) => s + h.rate, 0);
  const hitValue = hits.reduce((s, h) => s + h.rate * h.avg, 0);
  const bulk = SLOTS.Common * tierValue(by("Common")) + SLOTS.Uncommon * tierValue(by("Uncommon"));
  const rareSlot = Math.max(0, RARE_SLOT - hitRate) * tierValue(by("Rare"));
  const perPack = bulk + rareSlot + hitValue;
  return { perPack, hitShare: perPack ? hitValue / perPack : 0 };
}

const cheapestOpen = (listings, kind) =>
  (listings || [])
    .filter((l) => l.label === kind && (l.status === "selling" || l.status === "preorder") && typeof l.price === "number")
    .sort((a, b) => a.price - b.price)[0] || null;
export { cheapestOpen };

// Is opening this product worth it? ratio = card value you can expect / what the product costs.
export function worthOpening(list, kind, price) {
  const packs = PACKS[kind];
  const ev = packEV(list);
  if (!packs || !ev || !(price > 0)) return null;
  const value = ev.perPack * packs;
  const ratio = value / price;
  const state = ratio >= 0.85 ? "good" : ratio >= 0.6 ? "fair" : "poor";
  return { packs, value: Math.round(value), ratio, pct: Math.round(ratio * 100), state, perPack: ev.perPack, hitShare: ev.hitShare };
}

// The best cards of a set and how top-heavy its value is.
export function setHighlights(list) {
  if (!list || list.length < 20) return null;
  const priced = list.filter((c) => typeof c[3] === "number");
  if (priced.length < list.length * 0.6) return null;
  const sorted = [...priced].sort((a, b) => b[3] - a[3]);
  const total = priced.reduce((s, c) => s + c[3], 0);
  const top3 = sorted.slice(0, 3).reduce((s, c) => s + c[3], 0);
  const share = total ? Math.round((top3 / total) * 100) : 0;
  const worth10 = priced.filter((c) => c[3] >= 10).length;
  const worth1 = priced.filter((c) => c[3] >= MIN_CARD_VALUE).length;
  const style = share >= 50 ? "topheavy" : share <= 30 ? "balanced" : "mixed";
  return { top: sorted.slice(0, 5).map((c) => ({ name: c[0], number: c[1], rarity: c[2], aud: c[3] })), total: Math.round(total), share, worth10, worth1, cards: list.length, style };
}

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// What this product type usually costs: the middle of the cheapest in-stock price in other recent English sets.
export function usualPrice(releases, release, kind, today) {
  const cutoff = Date.parse(today) - 150 * 864e5; // older sets may be sold out and marked up, which is not a normal price
  const prices = [];
  for (const r of releases) {
    if (r.id === release.id || r.language !== "English" || Date.parse(r.date) < cutoff || Date.parse(r.date) > Date.parse(today) + 200 * 864e5) continue;
    const hit = cheapestOpen(r.listings, kind);
    if (hit) prices.push(hit.price);
  }
  if (prices.length < 3) return null;
  return { median: Math.round(median(prices)), sets: prices.length };
}

export function priceVsUsual(price, usual) {
  if (!usual || !(price > 0)) return null;
  const pct = Math.round(((price - usual.median) / usual.median) * 100);
  const state = pct <= -8 ? "cheap" : pct >= 20 ? "high" : pct >= 8 ? "above" : "normal";
  const text = { cheap: "Cheaper than usual", normal: "About the usual price", above: "A bit above the usual price", high: "Well above the usual price" }[state];
  return { pct, state, text, ...usual };
}

// One plain sentence on whether to open it, keep it sealed, or buy singles instead.
export function openKeepSell({ worth, ebay, price }) {
  const premium = ebay && typeof ebay.median === "number" && ebay.count >= 3 && price > 0 ? Math.round(((ebay.median - price) / price) * 100) : null;
  if (premium != null && premium >= 20) return { action: "keep", text: `Sealed ones sell on eBay for about ${premium}% more than this price. Keep it sealed (or resell it) rather than opening it.`, premium };
  if (worth && worth.state === "good") return { action: "open", text: `Opening is close to fair: expect about ${worth.pct}% of the price back in cards.`, premium };
  if (worth && worth.state === "poor") return { action: "singles", text: `Opening usually loses money (about ${worth.pct}% of the price back in cards). If you want particular cards, buying those singles costs less.`, premium };
  if (worth) return { action: "fun", text: `Fine to open for the fun of it, but expect about ${worth.pct}% of the price back in cards.`, premium };
  if (premium != null && premium <= -5) return { action: "buy", text: `Sealed ones sell on eBay for less than this shop price, so check eBay before buying.`, premium };
  return null;
}

// "releaseId|kind" -> { median, sets }, written by the scraper so alerts can say whether a price is normal.
export function usualTable(releases, today) {
  const out = {};
  for (const r of releases) for (const kind of OPENABLE) {
    const u = usualPrice(releases, r, kind, today);
    if (u) out[`${r.id}|${kind}`] = u;
  }
  return out;
}
export const usualSource = (table) => `// Written by scripts/scrape.mjs. Do not edit by hand.\nexport const usual = ${JSON.stringify(table, null, 1)};\n`;

// How a price compares with what big stores charge (the closest thing to an RRP).
export function retailVs(price, kind, retail = RETAIL) {
  const ref = retail.prices[kind];
  if (!ref || !(price > 0)) return null;
  const pct = Math.round(((price - ref) / ref) * 100);
  const state = pct <= -10 ? "below" : pct >= 25 ? "far" : pct >= 10 ? "over" : "at";
  const text = { below: "Under the usual store price", at: "About the usual store price", over: "Over the usual store price", far: "Far over the usual store price" }[state];
  return { ref, pct, state, text, asOf: retail.asOf };
}

// Lowest, average and highest price among shops that have it to buy.
export function shopSpread(listings, kind) {
  const p = (listings || []).filter((l) => l.label === kind && (l.status === "selling" || l.status === "preorder") && typeof l.price === "number").map((l) => l.price);
  if (!p.length) return null;
  return { low: Math.min(...p), high: Math.max(...p), avg: Math.round(p.reduce((s, x) => s + x, 0) / p.length), shops: p.length };
}

// Chance of pulling each of the set's best cards from this product, and the best case.
export function chaseOdds(list, kind, count = 3) {
  const packs = PACKS[kind];
  if (!packs || !list) return null;
  const priced = list.filter((c) => typeof c[3] === "number");
  if (priced.length < list.length * 0.6) return null;
  const tier = {};
  for (const c of priced) tier[c[2]] = (tier[c[2]] || 0) + 1;
  const odds = priced
    .filter((c) => HIT_RATE[c[2]])
    .sort((a, b) => b[3] - a[3])
    .slice(0, count)
    .map((c) => {
      const perPack = HIT_RATE[c[2]] / tier[c[2]];
      const chance = 1 - Math.pow(1 - perPack, packs);
      return { name: c[0], rarity: c[2], aud: Math.round(c[3]), chance: Math.round(chance * 1000) / 10, oneIn: Math.round(1 / chance) };
    });
  return odds.length ? odds : null;
}

// "Buy now" needs a real reason: clearly under the usual store price, or the cards inside are worth the price.
// A price far below the store price is more likely a placeholder (shops often list a rough preorder price and change it later), so it gets a "check" flag instead.
export function buyNow({ vsRetail, vsUsual, worth, preorder = false }) {
  const reasons = [];
  const tooLow = vsRetail && vsRetail.pct <= -30;
  if (vsRetail && vsRetail.pct <= -10 && !tooLow) reasons.push(`${-vsRetail.pct}% under the usual store price (A$${vsRetail.ref})`);
  if (worth && worth.ratio >= 1) reasons.push(`the cards inside are worth about ${worth.pct}% of the price`);
  if (tooLow) {
    return { kind: "check", reasons: [], text: `This is ${-vsRetail.pct}% under the usual store price (A$${vsRetail.ref}), which is unusual.${preorder ? " Shops sometimes list a rough preorder price and raise it before release," : ""} so check the price at checkout before counting on it.`.replace(", so check", " so check") };
  }
  if (!reasons.length) return null;
  if (vsUsual && vsUsual.pct <= -15) reasons.push(`${-vsUsual.pct}% under what other recent sets cost`);
  const note = preorder ? " Preorder prices can still change before release." : "";
  return { kind: "buy", reasons, text: `Good price: ${reasons.join(", and ")}.${note}` };
}
