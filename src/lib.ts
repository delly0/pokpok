import { useEffect, useState } from "react";

export const money = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const digits = n >= 100 ? 0 : 2;
  return `A$${n.toLocaleString("en-AU", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

// Australian date (Brisbane), as YYYY-MM-DD.
export const todayAU = (): string => new Date(Date.now() + 10 * 36e5).toISOString().slice(0, 10);

export const daysUntil = (iso: string): number => Math.round((Date.parse(iso) - Date.parse(todayAU())) / 864e5);

const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", { timeZone: "UTC", ...opts });
export const longDate = (iso: string) => fmt(iso, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const shortDate = (iso: string) => fmt(iso, { day: "numeric", month: "short" });
export const monthOf = (iso: string) => fmt(iso, { month: "long", year: "numeric" });
export const weekday = (iso: string) => fmt(iso, { weekday: "short" });
export const dayNum = (iso: string) => String(Number(iso.slice(8, 10)));

export function countdown(iso: string): string {
  const d = daysUntil(iso);
  if (d === 0) return "Out today";
  if (d === 1) return "Tomorrow";
  if (d > 1) return d < 60 ? `In ${d} days` : `In ${Math.round(d / 7)} weeks`;
  return d === -1 ? "Out yesterday" : `Out ${-d} days ago`;
}

export const ago = (ms: number | null | undefined): string => {
  if (!ms) return "never";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 2) return "just now";
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

export const bigImage = (url: string) => url.replace(/_200w\.jpg$/, "_in_1000x1000.jpg");

// Tiny hash router: "#/set/en:123/cards?q=x" becomes { path: ["set", "en:123", "cards"], query }.
export type Route = { path: string[]; query: URLSearchParams };

function parse(): Route {
  const [p, q = ""] = window.location.hash.replace(/^#\/?/, "").split("?");
  return { path: p.split("/").filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q) };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function go(to: string, replace = false) {
  if (replace) window.location.replace(`#${to}`);
  else window.location.hash = to;
}

export function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const save = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      // private mode: the choice just does not persist
    }
  };
  return [value, save];
}
