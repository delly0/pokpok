import { describe, expect, it } from "vitest";
import { classify, itemKeyFor } from "../shared/catalog";
import { offerPacks, packValue, type ValueOffer } from "../shared/value";

const offer = (kind: string, price: number, extra: Partial<ValueOffer> = {}): ValueOffer => ({
  itemKey: `en:1|${kind}`,
  kind,
  name: kind,
  title: `Flowing Fists ${kind}`,
  shopId: "goodgames",
  retailer: "Good Games",
  url: "https://example.com",
  price,
  status: "preorder",
  ...extra,
});

describe("offerPacks", () => {
  it("reads the count from the title", () => {
    expect(offerPacks("Perfect Order Booster Box (36 Pack Sealed)", "Booster Box", "en")).toEqual({ packs: 36, assumed: false });
    expect(offerPacks("Chaos Rising Three Booster Blister", "Blister", "en")).toEqual({ packs: 3, assumed: false });
  });
  it("assumes the usual count only where it is safe", () => {
    expect(offerPacks("Delta Reign Elite Trainer Box", "Elite Trainer Box", "en")).toEqual({ packs: 9, assumed: true });
    expect(offerPacks("Half Booster Box", "Half Booster Box", "en")).toEqual({ packs: 18, assumed: true });
    expect(offerPacks("Japanese Booster Box", "Booster Box", "ja")).toBeNull();
    expect(offerPacks("Pokemon Center Elite Trainer Box", "Elite Trainer Box", "en")).toBeNull();
    expect(offerPacks("Pitch Black Checklane Blister", "Blister", "en")).toBeNull();
  });
});

describe("packValue", () => {
  const offers = [offer("Booster Bundle", 50), offer("Booster Box", 306), offer("Elite Trainer Box", 100)];

  it("ranks by price per pack and prices the extras against the cheapest loose pack", () => {
    const rows = packValue(offers, "en");
    expect(rows.map((r) => [r.kind, r.perPack, r.extras])).toEqual([
      ["Booster Bundle", 8.33, null],
      ["Booster Box", 8.5, null],
      ["Elite Trainer Box", 11.11, 25],
    ]);
  });

  it("keeps a half box apart from a full box", () => {
    const rows = packValue([offer("Booster Box", 306), offer("Half Booster Box", 170)], "en");
    expect(rows.map((r) => [r.packs, r.cost])).toEqual([
      [36, 306],
      [18, 170],
    ]);
  });

  it("takes the cheapest shop you can buy from", () => {
    const rows = packValue([offer("Booster Bundle", 40, { status: "out_of_stock" }), offer("Booster Bundle", 60), offer("Booster Bundle", 55)], "en");
    expect(rows).toHaveLength(1);
    expect(rows[0].cost).toBe(55);
  });

  it("lists sold out products last, without pricing extras off them", () => {
    const rows = packValue(
      [offer("Booster Box", 200, { status: "out_of_stock" }), offer("Booster Pack", 9), offer("Elite Trainer Box", 89, { status: "out_of_stock" })],
      "en",
    );
    expect(rows.map((r) => [r.kind, r.status, r.extras])).toEqual([
      ["Booster Pack", "preorder", null],
      ["Booster Box", "out_of_stock", null],
      ["Elite Trainer Box", "out_of_stock", 8],
    ]);
  });

  it("adds postage when asked", () => {
    expect(packValue([offer("Booster Bundle", 50)], "en", true)[0].cost).toBe(59);
  });

  it("leaves extras blank with nothing to compare against", () => {
    expect(packValue([offer("Elite Trainer Box", 100)], "en")[0].extras).toBeNull();
  });
});

describe("half booster boxes", () => {
  it("are filed apart from full boxes", () => {
    for (const t of ["Flowing Fists Half Booster Box", "Flowing Fists Booster Box (18 Packs)", "Flowing Fists Half Booster Display"]) expect(classify(t)).toBe("Half Booster Box");
    for (const t of ["Flowing Fists Booster Box", "Flowing Fists Booster Box (36 Packs)"]) expect(classify(t)).toBe("Booster Box");
    expect(itemKeyFor("en:1", "Half Booster Box", "x")).not.toBe(itemKeyFor("en:1", "Booster Box", "x"));
  });
});
