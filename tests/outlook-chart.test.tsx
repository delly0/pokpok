import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OutlookChart } from "../src/views/OutlookChart";

const horizons = [
  { months: 3, lo: -0.05, mid: 0.1, hi: 0.3, method: "trees" },
  { months: 6, lo: -0.1, mid: 0.15, hi: 0.5, method: "pooled" },
  { months: 12, lo: -0.1, mid: 0.3, hi: 0.9, method: "pooled" },
];
const history = [
  { d: "2025-01-06", p: 80 },
  { d: "2025-01-13", p: 90 },
  { d: "2026-12-15", p: 100 },
];
const draw = (over: Partial<Parameters<typeof OutlookChart>[0]> = {}) => renderToStaticMarkup(<OutlookChart basis={100} horizons={horizons} history={history} asOf="2026-12-15" shop={null} {...over} />);

describe("OutlookChart", () => {
  it("draws history, the range and a bar with a dot for each horizon", () => {
    const html = draw();
    expect(html).toContain('class="oh"');
    expect(html).toContain('class="of"');
    expect(html.match(/class="ob"/g)).toHaveLength(3);
    expect(html.match(/class="od"/g)).toHaveLength(3);
    expect(html).toContain("3m");
    expect(html).toContain("12m");
  });

  it("describes itself for screen readers, in dollars", () => {
    expect(draw()).toContain('aria-label="Price history and forecast. Now A$100. In 3 months likely A$95.12 to A$135."');
  });

  it("still draws the range when there is no history yet", () => {
    const html = draw({ history: [] });
    expect(html).not.toContain('class="oh"');
    expect(html).toContain('class="of"');
  });

  it("shows the shop price line and how it compares, only when there is one", () => {
    expect(draw()).not.toContain('class="os"');
    const html = draw({ shop: 112 });
    expect(html).toContain('class="os"');
    expect(html).toContain("+12% vs market");
    expect(draw({ shop: 90 })).toContain("−10% vs market");
  });

  it("draws nothing without forecast horizons", () => {
    expect(draw({ horizons: [] })).toBe("");
  });

  it("produces no NaN coordinates, even for a flat price", () => {
    const flat = [{ months: 3, lo: 0, mid: 0, hi: 0, method: "trees" }];
    expect(draw({ horizons: flat, history: [{ d: "2026-12-01", p: 100 }, { d: "2026-12-15", p: 100 }] })).not.toMatch(/NaN|Infinity/);
  });
});
