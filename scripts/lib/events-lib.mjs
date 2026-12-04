// Works out what changed between two daily runs, for push alerts. Pure functions, no network.
// Event types: preorder (a preorder opened), restock, price_drop, announced (new release), dateChange.

const GONE = new Set(["out_of_stock", "sold_out_final"]);
const available = (s) => s === "selling" || s === "preorder";
const rowKey = (releaseId, r) => `${r.retailer}|${releaseId}|${r.label || ""}`;

function flatten(byRelease) {
  const m = new Map();
  for (const [releaseId, rows] of Object.entries(byRelease || {})) for (const r of rows) m.set(rowKey(releaseId, r), { releaseId, ...r });
  return m;
}

// prev and next are the byRelease maps from src/listings.json. A shop that had no rows yesterday
// is treated as newly added: its rows set the baseline and raise no alerts.
export function diffListings(prev, next, day, { languageTracking = false } = {}) {
  const before = flatten(prev);
  const hadRows = new Set(Object.keys(prev || {}).filter((id) => (prev[id] || []).length));
  const knownShops = new Set([...before.values()].map((r) => r.retailer));
  const events = [];
  const firstSeen = new Set();
  for (const [key, row] of flatten(next)) {
    if (!knownShops.has(row.retailer)) continue;
    const p = before.get(key);
    let type = null;
    // First Australian listing of a release that is not in English (a Japanese set reaching an Australian shop).
    if (languageTracking && row.language && row.language !== "English" && !hadRows.has(row.releaseId)) {
      if (firstSeen.has(row.releaseId)) continue; // one alert per release, not one per shop row
      firstSeen.add(row.releaseId);
      type = "firstAU";
    }
    else if (!p) {
      if (row.status === "preorder") type = "preorder";
    } else if (row.status === "preorder" && p.status !== "preorder") type = "preorder";
    else if (GONE.has(p.status) && row.status === "selling") type = "restock";
    else if (available(row.status) && typeof row.price === "number" && typeof p.price === "number" && row.price <= p.price * 0.95 && p.price - row.price >= 2) type = "price_drop";
    if (type) events.push({ id: type === "firstAU" ? `firstAU|${row.releaseId}` : `${type}|${key}|${day}`, type, releaseId: row.releaseId, retailer: row.retailer, label: row.label || null, url: row.url, language: row.language || null, price: row.price ?? null, prev: p ? p.price ?? null : null, day });
  }
  return events;
}

// prevList and nextList are [{ id, name, date }]. An empty previous list is a baseline, not news.
export function diffReleases(prevList, nextList, day) {
  if (!prevList.length) return [];
  const before = new Map(prevList.map((r) => [r.id, r]));
  const events = [];
  for (const r of nextList) {
    const p = before.get(r.id);
    if (!p) events.push({ id: `announced|${r.id}`, type: "announced", releaseId: r.id, name: r.name, date: r.date, day });
    else if (p.date !== r.date) events.push({ id: `dateChange|${r.id}|${r.date}`, type: "dateChange", releaseId: r.id, name: r.name, prev: p.date, date: r.date, day });
  }
  return events;
}

// Adds new events (skipping ids already stored) and drops anything older than keepDays.
export function mergeEvents(old, fresh, day, keepDays = 14) {
  const cutoff = new Date(Date.parse(day) - keepDays * 864e5).toISOString().slice(0, 10);
  const have = new Set(old.map((e) => e.id));
  return [...old, ...fresh.filter((e) => !have.has(e.id))].filter((e) => e.day >= cutoff);
}

export async function readEvents(fileUrl) {
  try {
    return (await import(fileUrl.href + "?t=" + Date.now())).events || [];
  } catch {
    return [];
  }
}

export const eventsSource = (events) => `// Written by the daily job (scripts/scrape.mjs and scripts/sets.mjs). Do not edit by hand.\nexport const events = ${JSON.stringify(events, null, 2)};\n`;

// { "release|kind": { price, retailer, url } }: the cheapest in-stock price for each standard product type.
const STANDARD = new Set(["Elite Trainer Box", "Booster Bundle", "Booster Box", "Booster Pack", "Ultra Premium Collection"]);
export function lowestPrices(byRelease) {
  const out = {};
  for (const [releaseId, rows] of Object.entries(byRelease || {})) {
    for (const r of rows) {
      if (!STANDARD.has(r.label) || !available(r.status) || typeof r.price !== "number") continue;
      const k = `${releaseId}|${r.label}`;
      if (!out[k] || r.price < out[k].price) out[k] = { price: r.price, retailer: r.retailer, url: r.url };
    }
  }
  return out;
}

export const lowestSource = (lowest) => `// Written by scripts/scrape.mjs. Do not edit by hand.\nexport const lowest = ${JSON.stringify(lowest, null, 2)};\n`;
