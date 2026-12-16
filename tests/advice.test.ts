import { describe, expect, it } from "vitest";
import { buyBelow, shouldSell } from "../shared/advice";

describe("advice", () => {
  it("takes fees and savings off the expected price", () => {
    expect(buyBelow(100, 0)).toBe(86.03);
    expect(buyBelow(100, Math.log(1.2))).toBeGreaterThan(100);
  });
  it("only says sell when lagging and below savings", () => {
    expect(shouldSell(0, "down")).toBe(true);
    expect(shouldSell(0, "flat")).toBe(false);
    expect(shouldSell(Math.log(1.05), "down")).toBe(false);
  });
});
