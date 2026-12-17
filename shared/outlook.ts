// Geometry and wording for the price outlook chart. Pure functions, so they are tested without a browser.
export type HistoryPoint = { d: string; p: number };
export type Horizon = { months: number; lo: number; mid: number; hi: number; method: string };

const DAY = 864e5;
export const dayMs = (d: string): number => Date.parse(`${d}T00:00:00Z`);

// The model gives changes as logs, so a price is the starting price times e to that power.
export const priceAt = (basis: number, change: number): number => basis * Math.exp(change);

// Each horizon as dollar prices and a date, counting a month as 30.44 days.
export const fan = (basis: number, horizons: Horizon[], from: number) =>
  horizons.map((h) => ({ months: h.months, t: from + h.months * 30.44 * DAY, lo: priceAt(basis, h.lo), mid: priceAt(basis, h.mid), hi: priceAt(basis, h.hi) }));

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
