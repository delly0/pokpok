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
