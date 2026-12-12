// Buying guide maths: is a box worth opening, what are a set's best cards, is the price normal, open / keep / sell.
// Everything here is an estimate from public data. Pure functions, tested in scripts/test-scrape.mjs.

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

// The RRP of each product, only from what shops themselves show: a crossed-out "was" price.
// Many shops cross out their own old or aftermarket price instead, so a shop only counts when it is forced (marked "rrp": true
// in data/shops.json, like Gameology which prints "7% off RRP") or its crossed-out prices behave like an RRP: at least 3
// boxes/bundles whose per-pack figure agrees within 6%.
// Boxes, bundles and packs with no listed RRP use the per-pack RRP of a trusted one, for sets released on or after it.
// Hand-entered RRPs in data/rrp-overrides.json ({"releaseId|kind": amount}) win over everything.
// Returns { "releaseId|kind": { ref, source: "Gameology" | "per pack" | "entered", perPack? } }.
export function trustedRrpShops(releases, forced = []) {
  const per = new Map();
  for (const r of releases) {
    for (const l of r.listings || []) {
      if (!(typeof l.was === "number" && l.was > l.price) || !["Booster Box", "Booster Bundle"].includes(l.label)) continue;
      const a = per.get(l.retailer) || [];
      a.push(l.was / PACKS[l.label]);
      per.set(l.retailer, a);
    }
  }
  const trusted = new Set(forced);
  for (const [shop, v] of per) {
    if (v.length < 3) continue;
    const m = median(v);
    if (v.every((x) => Math.abs(x - m) / m <= 0.06)) trusted.add(shop);
  }
  return trusted;
}

export function rrpTable(releases, { forced = [], overrides = {} } = {}) {
  const trusted = trustedRrpShops(releases, forced);
  const out = {};
  const perPackSamples = [];
  for (const r of releases) {
    if (r.language && r.language !== "English") continue;
    for (const kind of OPENABLE) {
      const was = (r.listings || []).filter((l) => l.label === kind && trusted.has(l.retailer) && typeof l.was === "number" && l.was > l.price);
      if (!was.length) continue;
      const counts = new Map();
      for (const l of was) counts.set(l.was, (counts.get(l.was) || 0) + 1);
      const ref = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      out[`${r.id}|${kind}`] = { ref, source: was.find((l) => l.was === ref).retailer };
      if (kind !== "Elite Trainer Box") perPackSamples.push(ref / PACKS[kind]);
    }
  }
  if (perPackSamples.length) {
    const perPack = Math.round(median(perPackSamples) * 100) / 100;
    // The per-pack RRP only applies to sets released at or after the first set whose RRP is shown: earlier sets were priced lower.
    const since = releases.filter((r) => Object.keys(out).some((k) => k.startsWith(`${r.id}|`) && out[k].source !== "per pack")).map((r) => r.date).sort()[0];
    for (const r of releases) {
      if (r.language && r.language !== "English") continue;
      if (!since || r.date < since) continue;
      for (const kind of ["Booster Box", "Booster Bundle", "Booster Pack"]) {
        const key = `${r.id}|${kind}`;
        if (!out[key] && (r.listings || []).some((l) => l.label === kind)) out[key] = { ref: Math.round(perPack * PACKS[kind] * 100) / 100, source: "per pack", perPack };
      }
    }
  }
  for (const [key, ref] of Object.entries(overrides)) if (typeof ref === "number" && ref > 0) out[key] = { ref, source: "entered" };
  return out;
}
export const rrpSource = (table) => `// Written by scripts/scrape.mjs. Do not edit by hand.\nexport const rrp = ${JSON.stringify(table, null, 1)};\n`;

// How a price compares with the RRP of that product. rrp = { ref, source }.
export function retailVs(price, rrp) {
  if (!rrp || !rrp.ref || !(price > 0)) return null;
  const pct = Math.round(((price - rrp.ref) / rrp.ref) * 100);
  const state = pct <= -5 ? "below" : pct >= 25 ? "far" : pct >= 5 ? "over" : "at";
  const text = { below: "Under RRP", at: "At RRP", over: "Over RRP", far: "Far over RRP" }[state];
  const note = rrp.source === "per pack" ? `A$${rrp.perPack} a pack` : rrp.source === "entered" ? "entered by hand" : `listed by ${rrp.source}`;
  return { ref: rrp.ref, pct, state, text, note };
}

// Every standard product of a release that earns a "buy now" flag (used on calendar cards, the Prices tab and the release page).
export function buyFlags(release, rrp, list) {
  const out = [];
  for (const kind of OPENABLE) {
    const c = cheapestOpen(release.listings, kind);
    if (!c) continue;
    const rv = retailVs(c.price, rrp[`${release.id}|${kind}`]);
    const worth = worthOpening(list, kind, c.price);
    const b = buyNow({ vsRetail: rv, worth, preorder: c.status === "preorder" });
    if (b) out.push({ ...b, kind, listing: c, pct: rv ? rv.pct : null });
  }
  return out;
}

// Lowest, average and highest price among shops that have it to buy.
export function shopSpread(listings, kind) {
  const p = (listings || []).filter((l) => l.label === kind && (l.status === "selling" || l.status === "preorder") && typeof l.price === "number").map((l) => l.price);
  if (!p.length) return null;
  const sorted = [...p].sort((a, b) => a - b);
  return { second: sorted[1], low: Math.min(...p), high: Math.max(...p), avg: Math.round(p.reduce((s, x) => s + x, 0) / p.length), shops: p.length };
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

// "Buy now" needs a real reason: clearly under the RRP, or the cards inside are worth the price.
// A deal at a single shop counts. Being cheap against other sets is only ever mentioned as extra.
export function buyNow({ vsRetail, vsUsual, worth, preorder = false }) {
  const reasons = [];
  if (vsRetail && vsRetail.pct <= -10) reasons.push(`${-vsRetail.pct}% under the RRP (A$${vsRetail.ref}, ${vsRetail.note})`);
  if (worth && worth.ratio >= 1) reasons.push(`the cards inside are worth about ${worth.pct}% of the price`);
  if (!reasons.length) return null;
  if (vsUsual && vsUsual.pct <= -15) reasons.push(`${-vsUsual.pct}% under what other recent sets cost`);
  const note = preorder ? " Preorder prices can still change before release." : "";
  return { kind: "buy", reasons, text: `Good price: ${reasons.join(", and ")}.${note}` };
}
