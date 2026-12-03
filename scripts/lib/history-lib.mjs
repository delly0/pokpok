// Turns the daily observations into a compact price history that is kept forever,
// so the raw observation log can be trimmed. Pure functions, no network.
import { STANDARD_KINDS } from "./catalog-lib.mjs";

export const brisbaneDay = (iso) => new Date(Date.parse(iso) + 10 * 3600e3).toISOString().slice(0, 10);
const AVAILABLE = new Set(["selling", "preorder"]);

// { "release|kind": { day: [lowestInStock|null, lowestListed] } } from catalogue rows.
// If a shop was read more than once in a day, only its latest read counts.
export function shopPoints(observations) {
  const latest = new Map();
  for (const o of observations) {
    if (o.source !== "catalog" || !o.ok || o.currency !== "AUD" || typeof o.price !== "number") continue;
    const kind = o.kind || o.label;
    if (!STANDARD_KINDS.has(kind)) continue; // only like-for-like products are charted
    const day = brisbaneDay(o.t);
    const k = `${o.shopId}|${o.releaseId}|${kind}|${day}`;
    const cur = latest.get(k) || { run: "", rows: [] };
    if (o.run > cur.run) {
      cur.run = o.run;
      cur.rows = [];
    }
    if (o.run === cur.run) cur.rows.push(o);
    latest.set(k, cur);
  }
  const out = {};
  for (const [k, v] of latest) {
    const [, releaseId, kind, day] = k.split("|");
    const key = `${releaseId}|${kind}`;
    const cell = ((out[key] ||= {})[day] ||= { low: null, any: null });
    for (const r of v.rows) {
      cell.any = cell.any == null ? r.price : Math.min(cell.any, r.price);
      if (AVAILABLE.has(r.status)) cell.low = cell.low == null ? r.price : Math.min(cell.low, r.price);
    }
  }
  const res = {};
  for (const [key, days] of Object.entries(out)) res[key] = Object.fromEntries(Object.entries(days).map(([d, c]) => [d, [c.low, c.any]]));
  return res;
}

// { "release|kind": { day: medianAskingPrice } } from data/market-history.jsonl lines (last line of a day wins).
export function ebayPoints(lines) {
  const out = {};
  for (const l of lines) {
    if (!l || typeof l.median !== "number" || !l.releaseId || !l.kind || !l.t) continue;
    ((out[`${l.releaseId}|${l.kind}`] ||= {})[brisbaneDay(l.t)] = l.median);
  }
  return out;
}

// store: { "release|kind": { shop: { day: [low, any] }, ebay: { day: median } } }. A day's new reading replaces the old one.
export function mergeHistory(store, shop, ebay) {
  const out = JSON.parse(JSON.stringify(store || {}));
  for (const [key, days] of Object.entries(shop)) Object.assign(((out[key] ||= {}).shop ||= {}), days);
  for (const [key, days] of Object.entries(ebay)) Object.assign(((out[key] ||= {}).ebay ||= {}), days);
  return out;
}

// For the website: { release: { kind: { shop: [[day, low, any]], ebay: [[day, median]] } } }, oldest first.
export function toSiteHistory(store) {
  const out = {};
  for (const [key, v] of Object.entries(store)) {
    const [releaseId, kind] = key.split("|");
    const shop = Object.entries(v.shop || {}).sort((a, b) => a[0].localeCompare(b[0])).map(([d, [low, any]]) => [d, low, any]);
    const ebay = Object.entries(v.ebay || {}).sort((a, b) => a[0].localeCompare(b[0]));
    ((out[releaseId] ||= {})[kind] = { shop, ebay });
  }
  return out;
}

// Keeps recent observation lines in full; older ones live on in the compact history.
export function pruneObservations(lines, today, keepDays = 14) {
  const cutoff = new Date(Date.parse(today) - keepDays * 864e5).toISOString().slice(0, 10);
  return lines.filter((o) => !o.t || brisbaneDay(o.t) >= cutoff);
}
