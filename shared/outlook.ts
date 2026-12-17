// Geometry and wording for the price outlook chart. Pure functions, so they are tested without a browser.
export type HistoryPoint = { d: string; p: number };
export type Horizon = { months: number; lo: number; mid: number; hi: number; method: string; label?: string };
export type ReleaseInfo = {
  stage: "preorder" | "new";
  daysToRelease: number;
  releaseDate: string;
  points: { offset: number; lo: number; mid: number; hi: number; pBelow: number; n: number }[];
  soFar?: { mine: number; typical: number; lo: number; hi: number; n: number };
  dip?: { lo: number; mid: number; hi: number; day: number; n: number };
  rise?: { lo: number; mid: number; hi: number; n: number; pSpike: number };
};

const DAY = 864e5;
export const dayMs = (d: string): number => Date.parse(`${d}T00:00:00Z`);

// The model gives changes as logs, so a price is the starting price times e to that power.
export const priceAt = (basis: number, change: number): number => basis * Math.exp(change);

// Each horizon as dollar prices and a date, counting a month as 30.44 days.
export const fan = (basis: number, horizons: Horizon[], from: number) =>
  horizons.map((h) => ({ months: h.months, label: h.label, t: from + h.months * 30.44 * DAY, lo: priceAt(basis, h.lo), mid: priceAt(basis, h.mid), hi: priceAt(basis, h.hi) }));

// The price axis must hold the history, every forecast bound, today's price and the shop price, with a little room.
export function priceDomain(history: HistoryPoint[], points: { lo: number; hi: number }[], basis: number, shop: number | null): [number, number] {
  const all = [basis, ...history.map((h) => h.p), ...points.flatMap((p) => [p.lo, p.hi])];
  if (shop != null && shop > 0) all.push(shop);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.08 || hi * 0.05 || 1;
  return [Math.max(0, lo - pad), hi + pad];
}

export const scale = (d0: number, d1: number, r0: number, r1: number) => (v: number): number => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);

// How the shop price sits against the market price, e.g. 0.12 means 12% above.
export const shopGap = (shop: number, basis: number): number => shop / basis - 1;

export function methodWords(method: string): string {
  if (method === "trees") return "a model trained on past price moves of many products";
  if (method === "pooled") return "how similar products moved over the same stretch before";
  return "a rule based on past price moves";
}

const pc = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round((Math.exp(x) - 1) * 100))}%`;

// What past releases of this kind did, in plain words, for a preorder or new release: where the low usually came and what followed.
export function releaseNotes(r: ReleaseInfo): string[] {
  const out: string[] = [];
  const day = r.points.find((p) => p.offset === 0);
  if (r.soFar) out.push(`Since its first listing it is ${pc(r.soFar.mine)}. Past releases were typically ${pc(r.soFar.typical)} by this point (${pc(r.soFar.lo)} to ${pc(r.soFar.hi)}), so ${r.soFar.mine < r.soFar.lo ? "it has already fallen further than most" : r.soFar.mine > r.soFar.hi ? "it has held up better than most" : "this one is about typical"}.`);
  if (r.stage === "preorder" && day) out.push(`By release day, ${Math.round(day.pBelow * 100)}% of ${day.n} similar past releases were priced below where this one is now (typically ${pc(day.mid)}).`);
  if (r.dip) out.push(`The lowest point usually came about ${Math.round(r.dip.day)} days after release, typically ${pc(r.dip.mid)} from today (${pc(r.dip.lo)} to ${pc(r.dip.hi)}).`);
  if (r.rise) out.push(`A year after release, prices were typically ${pc(r.rise.mid)} from that low, and ${Math.round(r.rise.pSpike * 100)}% of ${r.rise.n} releases spiked 1.5× or more at some point.`);
  return out;
}
