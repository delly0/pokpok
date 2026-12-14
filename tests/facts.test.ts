import { describe, expect, it } from "vitest";
import { deriveItemFacts, australianRrp, isSpecial, outOfPrint, packCount, rarityStructure, releaseDate, reprintFromProducts, reprintFromStock } from "../shared/facts";

describe("packCount", () => {
  it("reads the number a shop states", () => {
    expect(packCount("Delta Reign Booster Box (36 Packs)", "Booster Box")).toEqual({ packs: 36, sure: "high" });
    expect(packCount("Three-Booster Blister", "Blister")).toEqual({ packs: 3, sure: "high" });
    expect(packCount("<p>Contains 9 Pokémon TCG booster packs and 1 promo card</p>", "Elite Trainer Box")?.packs).toBe(9);
  });
  it("falls back to the usual count, marked low", () => {
    expect(packCount("Delta Reign Elite Trainer Box", "Elite Trainer Box")).toEqual({ packs: 9, sure: "low" });
    expect(packCount("Mystery Tin", "Tin")).toBeNull();
  });
});

describe("australianRrp", () => {
  it("uses the median so one shop pricing far too high does not move it", () => {
    expect(australianRrp([120, 119.95, 120, 240])?.rrp).toBe(120);
  });
  it("is low confidence with fewer than 3 shops and null with none", () => {
    expect(australianRrp([120, 130])?.sure).toBe("low");
    expect(australianRrp([])).toBeNull();
  });
});

describe("releaseDate", () => {
  it("trusts TCGCSV by default", () => {
    expect(releaseDate("2026-09-16", ["2026-09-16"], "2026-09-20")).toEqual({ date: "2026-09-16", sure: "high" });
  });
  it("uses the shops when most agree on a date a week or more from TCGCSV", () => {
    expect(releaseDate("2026-09-01", ["2026-09-16", "2026-09-16", "2026-09-17"], "2026-09-20")).toEqual({ date: "2026-09-16", sure: "low" });
  });
  it("falls back to shops, then to first seen", () => {
    expect(releaseDate("1990-01-01", ["2026-09-16", "2026-09-16"], "2026-09-20").sure).toBe("high");
    expect(releaseDate(undefined, [], "2026-09-20")).toEqual({ date: "2026-09-20", sure: "low" });
  });
});

describe("isSpecial", () => {
  it("flags by name", () => {
    expect(isSpecial({ name: "Pokémon Center Elite Trainer Box", kind: "Elite Trainer Box", shopsEverStocking: 12, shopsTracked: 16 }).special).toBe(true);
  });
  it("does not flag a standard box", () => {
    expect(isSpecial({ name: "Booster Box", kind: "Booster Box", shopsEverStocking: 14, shopsTracked: 16 }).special).toBe(false);
  });
  it("flags thin stock on a non-standard kind together with a special set", () => {
    expect(isSpecial({ name: "Collection Box", kind: "Collection", shopsEverStocking: 1, shopsTracked: 16, setKind: "special" }).special).toBe(true);
  });
});

const run = (n: number, shops: number, start = "2026-01-01") =>
  Array.from({ length: n }, (_, i) => ({ d: new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10), shopsInStock: shops }));

describe("outOfPrint", () => {
  it("needs a past peak of 3+ shops and 30 days at 0 or 1", () => {
    expect(outOfPrint([...run(10, 5), ...run(30, 1, "2026-01-11")]).oop).toBe(true);
    expect(outOfPrint([...run(10, 5), ...run(20, 1, "2026-01-11")]).oop).toBe(false);
    expect(outOfPrint(run(60, 1)).oop).toBe(false);
  });
});

describe("reprints", () => {
  it("finds a second product with the same name", () => {
    expect(reprintFromProducts([{ productId: 1, name: "Delta Reign Booster Box" }, { productId: 2, name: "delta reign  booster box" }, { productId: 3, name: "Other" }])).toEqual(["delta reign booster box"]);
  });
  it("finds a restock with a price drop", () => {
    const days = [...run(14, 0).map((x) => ({ ...x, avg: 300 })), { d: "2026-01-15", shopsInStock: 5, avg: 200 }];
    expect(reprintFromStock(days)).toEqual(["2026-01-15"]);
  });
});

describe("rarityStructure", () => {
  it("counts numbers past the set size as secret rares", () => {
    const r = rarityStructure([
      { number: "1/82", rarity: "Common", usd: 1 },
      { number: "2/82", rarity: "Rare Holo", usd: 50 },
      { number: "83/82", rarity: "Secret Rare", usd: 400 },
      { number: "83/82", rarity: "Secret Rare", usd: 450 },
    ]);
    expect(r.setSize).toBe(82);
    expect(r.secretCount).toBe(2);
    expect(r.byRarity["Secret Rare"]).toBe(2);
    expect(r.top5Share).toBeGreaterThan(0.99);
  });
});

describe("deriveItemFacts", () => {
  const base = {
    today: "2026-12-14",
    name: "Elite Trainer Box",
    kind: "Elite Trainer Box",
    titles: ["Delta Reign Elite Trainer Box"],
    offers: [
      { shopId: "a", price: 120 },
      { shopId: "b", price: 119.95 },
      { shopId: "c", price: 240 },
    ],
    history: [{ d: "2026-12-14", avg: 120, shops: 3 }],
    setReleaseDate: "2026-12-01",
    shopsTracked: 16,
  };
  it("sets RRP from the median of first prices and remembers each shop's first price", () => {
    const first = deriveItemFacts(base);
    expect(first.rrp).toBe(120);
    expect(first.rrpSure).toBe("high");
    expect(first.packs).toBe(9);
    const later = deriveItemFacts({ ...base, today: "2026-12-20", offers: [{ shopId: "a", price: 90 }, { shopId: "d", price: 95 }], previous: first });
    expect(later.firstPrices.find((f) => f.shopId === "a")?.price).toBe(120);
    expect(later.firstPrices).toHaveLength(4);
    expect(later.firstSeen).toBe("2026-12-14");
  });
});
