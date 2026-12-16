import { describe, expect, it } from "vitest";
import { PULL_RATES, packsFor, percentile, poolsFor, pullRatesFor, rippedValue, simulate, summarize, type Card } from "../shared/rip";

const entry = PULL_RATES[0];

// Made-up cards, only to test the arithmetic. These are not real Pitch Black prices.
const toy = (): Card[] => [
  ...[5, 5, 0.5].map((aud) => ({ rarity: "Double Rare", aud })),
  ...[10, 20].map((aud) => ({ rarity: "Ultra Rare", aud })),
  ...[8, 12].map((aud) => ({ rarity: "Illustration Rare", aud })),
  ...[100, 300].map((aud) => ({ rarity: "Special Illustration Rare", aud })),
  { rarity: "Mega Hyper Rare", aud: 200 },
  { rarity: "Common", aud: 0.1 },
];

describe("pull rate registry", () => {
  it("records a source and a sample size for every set", () => {
    for (const p of PULL_RATES) {
      expect(p.source.url).toMatch(/^https:\/\//);
      expect(p.source.publishedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.sample.packs).toBeGreaterThan(0);
      expect(p.sample.label).not.toBe("");
      expect(p.rates.length).toBeGreaterThan(0);
      for (const r of p.rates) expect(r.rate).toBeGreaterThan(0);
    }
  });
  it("matches the English set by id or name, and nothing else", () => {
    expect(pullRatesFor("en:24688", "Pitch Black")?.name).toBe("Pitch Black");
    expect(pullRatesFor("en:999", "Pitch Black")?.name).toBe("Pitch Black");
    expect(pullRatesFor("en:24688", "Anything")?.name).toBe("Pitch Black");
    expect(pullRatesFor("en:999", "Perfect Order")).toBeNull();
    expect(pullRatesFor("ja:24688", "Pitch Black")).toBeNull();
    expect(pullRatesFor("en:s:pitch-black", "Pitch Black")).toBeNull();
  });
});

describe("packsFor", () => {
  it("prefers a count the shop states", () => {
    expect(packsFor("Elite Trainer Box", { packs: 11, sure: "high" }, entry)).toBe(11);
  });
  it("uses the sourced count for the standard product when the shop is silent or unsure", () => {
    expect(packsFor("Booster Box", { packs: 36, sure: "low" }, entry)).toBe(36);
    expect(packsFor("Elite Trainer Box", null, entry)).toBe(9);
    expect(packsFor("Booster Bundle", { packs: null, sure: null }, entry)).toBe(6);
    expect(packsFor("Build & Battle", null, entry)).toBe(4);
    expect(packsFor("Booster Pack", null, entry)).toBe(1);
  });
  it("shows nothing for collections, tins and premium boxes", () => {
    for (const k of ["Collection", "Tin", "Mini Tin", "Blister", "Ultra Premium Collection", "Battle Deck"]) {
      expect(packsFor(k, { packs: 4, sure: "high" }, entry)).toBeNull();
    }
  });
});

describe("poolsFor", () => {
  it("groups card values by published rarity, ignoring rarities with no published rate", () => {
    const pools = poolsFor(toy(), entry)!;
    expect(Object.keys(pools)).toEqual(entry.rates.map((r) => r.rarity));
    expect(pools["Ultra Rare"]).toEqual([10, 20]);
  });
  it("counts an unpriced card as worth nothing, so missing prices do not flatter the total", () => {
    const cards = [...toy(), { rarity: "Double Rare", aud: null }, { rarity: "Double Rare" }];
    expect(poolsFor(cards, entry)!["Double Rare"]).toEqual([5, 5, 0.5, 0, 0]);
  });
  it("accepts an alias for a rarity name, and ignores case", () => {
    const cards = toy().map((c) => (c.rarity === "Mega Hyper Rare" ? { ...c, rarity: "hyper rare" } : c));
    expect(poolsFor(cards, entry)!["Mega Hyper Rare"]).toEqual([200]);
  });
  it("returns null when a rarity has no priced cards, because the data is not ready", () => {
    expect(poolsFor(toy().filter((c) => c.rarity !== "Ultra Rare"), entry)).toBeNull();
    expect(poolsFor(toy().map((c) => (c.rarity === "Ultra Rare" ? { ...c, aud: undefined } : c)), entry)).toBeNull();
    expect(poolsFor([], entry)).toBeNull();
  });
});

describe("simulate", () => {
  it("averages packs x rate x mean card value, with cards under A$1 counted as nothing", () => {
    const pools = { A: [10, 30], B: [0.5, 50] }; // B's cheap card is worth nothing: mean 25
    const total = simulate(pools, { A: 0.2, B: 0.1 }, 36, { runs: 40000 });
    const mean = total.reduce((a, b) => a + b, 0) / total.length;
    expect(mean).toBeGreaterThan(36 * (0.2 * 20 + 0.1 * 25) * 0.97);
    expect(mean).toBeLessThan(36 * (0.2 * 20 + 0.1 * 25) * 1.03);
  });
  it("gives the same answer every time", () => {
    const pools = { A: [10, 30] };
    expect(Array.from(simulate(pools, { A: 0.2 }, 9, { runs: 50 }))).toEqual(Array.from(simulate(pools, { A: 0.2 }, 9, { runs: 50 })));
  });
  it("is worth nothing with no packs, and scales with the pack count", () => {
    const pools = { A: [10, 30] };
    expect(Math.max(...simulate(pools, { A: 0.2 }, 0, { runs: 100 }))).toBe(0);
    const mean = (n: number) => simulate(pools, { A: 0.2 }, n, { runs: 20000 }).reduce((a, b) => a + b, 0) / 20000;
    expect(mean(36) / mean(9)).toBeGreaterThan(3.8);
    expect(mean(36) / mean(9)).toBeLessThan(4.2);
  });
  it("handles a rate of one or more per pack", () => {
    const total = simulate({ A: [10] }, { A: 2.5 }, 4, { runs: 2000 });
    expect(total.reduce((a, b) => a + b, 0) / 2000).toBeGreaterThan(95);
    expect(total.reduce((a, b) => a + b, 0) / 2000).toBeLessThan(105);
  });
  it("refuses a rarity with no cards", () => {
    expect(() => simulate({ A: [10] }, { A: 0.1, B: 0.1 }, 9)).toThrow(/B/);
  });
});

describe("summarize", () => {
  it("matches numpy's percentiles", () => {
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([0, 10], 10)).toBe(1);
  });
  it("reports the middle, the 10 to 90 range and the chance of beating a price", () => {
    const totals = Float64Array.from({ length: 101 }, (_, i) => i); // 0..100
    const s = summarize(totals, 89.5);
    expect(s.typical).toBe(50);
    expect(s.lo).toBe(10);
    expect(s.hi).toBe(90);
    expect(s.mean).toBe(50);
    expect(s.pBeat).toBeCloseTo(11 / 101, 6);
    expect(summarize(totals, null).pBeat).toBeNull();
  });
});

describe("rippedValue", () => {
  it("a box is worth about 36 times a pack, and its range brackets the middle", () => {
    const box = rippedValue(entry, toy(), 36, 190)!;
    const pack = rippedValue(entry, toy(), 1, null)!;
    expect(box.lo).toBeLessThan(box.typical);
    expect(box.typical).toBeLessThan(box.hi);
    expect(box.mean / pack.mean).toBeGreaterThan(30);
    expect(box.mean / pack.mean).toBeLessThan(42);
    expect(box.pBeat).toBeGreaterThan(0);
    expect(box.pBeat).toBeLessThan(1);
    expect(pack.pBeat).toBeNull();
  });
  it("the chance of beating a price falls as the price rises", () => {
    const cheap = rippedValue(entry, toy(), 9, 10)!.pBeat!;
    const dear = rippedValue(entry, toy(), 9, 200)!.pBeat!;
    expect(cheap).toBeGreaterThan(dear);
  });
  it("is null without usable card data or packs", () => {
    expect(rippedValue(entry, [], 36, 190)).toBeNull();
    expect(rippedValue(entry, toy(), 0, 190)).toBeNull();
  });
});

// Real TCGCSV data for Pitch Black (group 24688), the chase-rarity cards only, US dollars as exported.
import hits from "./fixtures/pitch-black-hits.json";

describe("Pitch Black against its real TCGCSV export", () => {
  const fx = 1.55;
  const cards: Card[] = hits.map((h) => ({ rarity: h.rarity, aud: h.usd * fx }));
  it("finds every published rarity, with the card counts the set has", () => {
    const pools = poolsFor(cards, entry)!;
    expect(pools).not.toBeNull();
    expect(Object.fromEntries(Object.entries(pools).map(([k, v]) => [k, v.length]))).toEqual({
      "Double Rare": 10,
      "Ultra Rare": 18,
      "Illustration Rare": 11,
      "Special Illustration Rare": 6,
      "Mega Hyper Rare": 1,
    });
  });
  it("simulates close to the exact expected value", () => {
    const pools = poolsFor(cards, entry)!;
    const exact = entry.rates.reduce((sum, r) => {
      const v = pools[r.rarity].map((x) => (x >= 1 ? x : 0));
      return sum + 36 * r.rate * (v.reduce((a, b) => a + b, 0) / v.length);
    }, 0);
    const box = rippedValue(entry, cards, 36, null)!;
    expect(box.mean).toBeGreaterThan(exact * 0.95);
    expect(box.mean).toBeLessThan(exact * 1.05);
    expect(box.typical).toBeLessThan(box.mean); // the chase cards pull the average above the middle opening
  });
});
