// What opening the packs in a sealed product is worth: card market prices times pull chances, simulated many times.
// A port of model/rip.py, so the site can show it. Pure functions with no network, so they are testable offline.
//
// Pull rates are never guessed. A set only has ripped values when it has an entry in PULL_RATES below, taken from
// a published count of opened packs, with its source and sample size recorded next to the numbers.
import { norm } from "./text";

export type RarityRate = {
  rarity: string; // as TCGCSV names it
  aliases?: string[]; // other spellings of the same rarity
  rate: number; // share of packs that held at least one card of this rarity, as published
  margin?: number; // the published 95% confidence margin, same units as rate
};

export type PullRateSet = {
  name: string; // English set name, as TCGCSV names it once the "ME05:" prefix is removed
  groupId: number; // TCGplayer group id, so the set key is "en:<groupId>"
  rates: RarityRate[];
  source: {
    publisher: string;
    title: string;
    url: string;
    publishedOn: string;
    // The publisher's page needs JavaScript to show its table, so the numbers were read from pages quoting it.
    readFrom: string[];
  };
  sample: { packs: number; atLeast: boolean; label: string };
  // Packs inside each standard product, for products where the shop does not say.
  packsByKind: Record<string, number>;
  packsSource: string;
};

export const PULL_RATES: PullRateSet[] = [
  {
    name: "Pitch Black",
    groupId: 24688,
    rates: [
      { rarity: "Double Rare", rate: 0.2102, margin: 0.0121 },
      { rarity: "Ultra Rare", rate: 0.083, margin: 0.0082 },
      { rarity: "Illustration Rare", rate: 0.1101, margin: 0.0093 },
      { rarity: "Special Illustration Rare", rate: 0.0125, margin: 0.0033 },
      { rarity: "Mega Hyper Rare", aliases: ["Hyper Rare"], rate: 0.0009, margin: 0.0009 },
    ],
    source: {
      publisher: "TCGplayer Authentication Center",
      title: "Pokémon TCG: Pitch Black Pull Rates",
      url: "https://www.tcgplayer.com/content/article/Pok%C3%A9mon-TCG-Pitch-Black-Pull-Rates/069a5fda-2d1f-44a1-97de-b6dcdc5abfb8/",
      publishedOn: "2026-07-21",
      readFrom: ["tcgspikes.com/guides/pokemon/is-pitch-black-worth-it", "samuraiswordtokyo.com (Pitch Black pull rates)", "playqub.it/blog/pokemon-pull-rates"],
    },
    sample: { packs: 4000, atLeast: true, label: "more than 4,000 packs" },
    packsByKind: { "Booster Box": 36, "Half Booster Box": 18, "Elite Trainer Box": 9, "Booster Bundle": 6, "Build & Battle": 4, "Booster Pack": 1 },
    packsSource: "Retailer listings for the English products: a 36-pack booster box, 6-pack booster bundle, 9-pack Elite Trainer Box and a Build & Battle box with 4 packs.",
  },
];

// Products the ripped value is shown for: plain boosters in known quantities. Collections, tins and premium boxes
// hold promo cards, other sets' packs or extra packs, so they are left out.
export const RIPPABLE_KINDS = new Set(["Booster Box", "Half Booster Box", "Elite Trainer Box", "Booster Bundle", "Booster Pack", "Build & Battle"]);

// The pull-rate entry for a set, or null when the set has no sourced rates. Matches the English set by TCGplayer
// group id, or by its name, so a wrong id cannot silently hide the feature.
export function pullRatesFor(setKey: string, setName: string): PullRateSet | null {
  const m = /^en:(\d+)$/.exec(setKey);
  if (!m) return null;
  const id = Number(m[1]);
  return PULL_RATES.find((p) => p.groupId === id || norm(p.name) === norm(setName)) ?? null;
}

// Packs in a product. A count a shop states for this item wins; otherwise the sourced count for the standard
// product. Null when neither is known, so nothing is shown rather than a guess.
export function packsFor(kind: string, stated: { packs: number | null; sure: "high" | "low" | null } | null, entry: PullRateSet): number | null {
  if (!RIPPABLE_KINDS.has(kind)) return null;
  if (stated?.packs && stated.sure === "high") return stated.packs;
  return entry.packsByKind[kind] ?? null;
}

export type Card = { rarity: string; aud?: number | null };

// Card values (AUD) by published rarity. A card with no price counts as worth nothing, so missing prices cannot
// make the total look better than it is. Null when a rarity has no priced cards, meaning the data is not ready.
export function poolsFor(cards: Card[], entry: PullRateSet): Record<string, number[]> | null {
  const pools: Record<string, number[]> = {};
  for (const r of entry.rates) {
    const names = new Set([r.rarity, ...(r.aliases ?? [])].map(norm));
    const mine = cards.filter((c) => names.has(norm(c.rarity)));
    if (!mine.some((c) => (c.aud ?? 0) > 0)) return null;
    pools[r.rarity] = mine.map((c) => c.aud ?? 0);
  }
  return pools;
}

// A small seeded generator, so the same cards give the same answer every time the panel opens.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Total value of `packs` packs, per run. Cards under `minCard` count as nothing: they are hard to sell.
// Each pack holds a given rarity with the published chance, and a hit is a uniformly random card of that rarity.
export function simulate(pools: Record<string, number[]>, rates: Record<string, number>, packs: number, opts: { minCard?: number; runs?: number; seed?: number } = {}): Float64Array {
  const { minCard = 1, runs = 20000, seed = 0 } = opts;
  const missing = Object.keys(rates).filter((k) => !pools[k]?.length);
  if (missing.length) throw new Error(`no cards of rarity: ${missing.join(", ")}`);
  const rand = mulberry32(seed);
  const total = new Float64Array(runs);
  for (const [rarity, rate] of Object.entries(rates)) {
    const v = pools[rarity].map((x) => (x >= minCard ? x : 0));
    const whole = Math.floor(rate);
    const frac = rate - whole;
    for (let r = 0; r < runs; r++) {
      let n = packs * whole;
      for (let p = 0; p < packs; p++) if (rand() < frac) n++;
      let sum = 0;
      for (let i = 0; i < n; i++) sum += v[Math.floor(rand() * v.length)];
      total[r] += sum;
    }
  }
  return total;
}

// Linear-interpolated percentile of a sorted array, the same as numpy's default.
export function percentile(sorted: ArrayLike<number>, p: number): number {
  const pos = ((sorted.length - 1) * p) / 100;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export type Ripped = { typical: number; lo: number; hi: number; mean: number; pBeat: number | null };

// Typical value (the middle opening), the range 8 in 10 openings fall in, and the chance the cards are worth more
// than `price` (null when there is no price to compare with).
export function summarize(totals: Float64Array, price: number | null): Ripped {
  const sorted = Float64Array.from(totals).sort();
  let beat = 0;
  if (price != null) for (const t of totals) if (t > price) beat++;
  return {
    typical: percentile(sorted, 50),
    lo: percentile(sorted, 10),
    hi: percentile(sorted, 90),
    mean: totals.reduce((a, b) => a + b, 0) / totals.length,
    pBeat: price != null ? beat / totals.length : null,
  };
}

// The whole calculation for one product. Null when the set, product or card data cannot support a number.
export function rippedValue(entry: PullRateSet, cards: Card[], packs: number, price: number | null): Ripped | null {
  const pools = poolsFor(cards, entry);
  if (!pools || !(packs > 0)) return null;
  const rates = Object.fromEntries(entry.rates.map((r) => [r.rarity, r.rate]));
  return summarize(simulate(pools, rates, packs), price);
}
