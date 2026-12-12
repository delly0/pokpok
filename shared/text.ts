// Text helpers shared by the scraper, Convex and the site.

export const norm = (s: unknown): string =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const slug = (s: unknown): string => norm(s).replace(/ /g, "-");

export const round2 = (n: number): number => Math.round(n * 100) / 100;

export const today = (now = Date.now()): string => new Date(now).toISOString().slice(0, 10);

export const daysBetween = (fromIso: string, toIso: string): number =>
  Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 864e5);

export const median = (values: number[]): number => {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return NaN;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

// The average of a set of shop prices, ignoring ones far from the middle (under half or over double the median):
// one shop asking A$2,800 for a A$300 box, or a mislabelled multi-pack, must not move the average.
export function typicalPrice(prices: number[]): number {
  if (!prices.length) return 0;
  const sorted = [...prices].sort((a, b) => a - b);
  const mid = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const kept = sorted.filter((p) => p >= mid / 2 && p <= mid * 2);
  const pool = kept.length ? kept : sorted;
  return Math.round((pool.reduce((a, b) => a + b, 0) / pool.length) * 100) / 100;
}
