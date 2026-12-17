import { describe, expect, it } from "vitest";
import { dayMs, fan, methodWords, priceAt, priceDomain, scale, shopGap } from "../shared/outlook";

describe("outlook chart", () => {
  it("turns log changes into prices", () => {
    expect(priceAt(100, 0)).toBe(100);
    expect(priceAt(100, Math.log(1.2))).toBeCloseTo(120, 6);
    expect(priceAt(100, Math.log(0.5))).toBeCloseTo(50, 6);
  });

  it("places each horizon in dollars and in time, ranges in order", () => {
    const from = dayMs("2026-12-15");
    const pts = fan(200, [{ months: 3, lo: -0.1, mid: 0.1, hi: 0.3, method: "trees" }, { months: 12, lo: 0, mid: 0.4, hi: 0.9, method: "pooled" }], from);
    expect(pts.map((p) => p.months)).toEqual([3, 12]);
    expect(pts[0].t - from).toBeCloseTo(3 * 30.44 * 864e5, 0);
    for (const p of pts) {
      expect(p.lo).toBeLessThanOrEqual(p.mid);
      expect(p.mid).toBeLessThanOrEqual(p.hi);
    }
    expect(pts[1].mid).toBeCloseTo(200 * Math.exp(0.4), 6);
  });

  it("keeps history, forecast bounds, today and the shop price on the axis", () => {
    const pts = [{ lo: 90, hi: 140 }];
    const [lo, hi] = priceDomain([{ d: "2025-01-01", p: 80 }, { d: "2025-02-01", p: 100 }], pts, 100, 300);
    expect(lo).toBeLessThan(80);
    expect(hi).toBeGreaterThan(300);
    expect(lo).toBeGreaterThanOrEqual(0);
  });

  it("works without history or a shop price, and never goes below zero", () => {
    const [lo, hi] = priceDomain([], [{ lo: 1, hi: 2 }], 1.5, null);
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeGreaterThan(2);
    const [a, b] = priceDomain([], [{ lo: 5, hi: 5 }], 5, null); // no spread at all
    expect(b).toBeGreaterThan(a);
  });

  it("scales onto the drawing area, flat domains included", () => {
    const x = scale(0, 10, 50, 150);
    expect(x(0)).toBe(50);
    expect(x(10)).toBe(150);
    expect(x(5)).toBe(100);
    expect(Number.isFinite(scale(3, 3, 0, 100)(3))).toBe(true);
  });

  it("reports the shop price against the market price", () => {
    expect(shopGap(112, 100)).toBeCloseTo(0.12, 6);
    expect(shopGap(90, 100)).toBeCloseTo(-0.1, 6);
  });

  it("names the method in plain words, with a fallback", () => {
    expect(methodWords("trees")).toMatch(/many products/);
    expect(methodWords("pooled")).toMatch(/similar products/);
    expect(methodWords("something new")).toMatch(/past price moves/);
  });
});
