// Pure helpers for the data health panel and the "scraper broke" alert.
export const STALE_HOURS = 30; // shops are read every 4 hours, so a day and a bit without news means something is wrong

// Builds the health summary from the observation lines (newest shop reads win).
export function summariseHealth(observations, { sets, marketUpdated, singlesUpdated, priceCheck } = {}) {
  const runs = observations.filter((o) => o.source === "catalog-run");
  const byShop = new Map();
  for (const o of runs) {
    const s = byShop.get(o.shopId) || { id: o.shopId, retailer: o.retailer, reads: [] };
    s.reads.push(o);
    byShop.set(o.shopId, s);
  }
  const shops = [...byShop.values()].map((s) => {
    s.reads.sort((a, b) => String(a.t).localeCompare(String(b.t)));
    const last = s.reads[s.reads.length - 1];
    const lastOk = [...s.reads].reverse().find((r) => r.ok);
    const recent = s.reads.slice(-6);
    return {
      id: s.id,
      retailer: s.retailer,
      ok: !!last.ok,
      at: last.t,
      products: last.products || 0,
      matched: last.matched || 0,
      error: last.ok ? null : String(last.error || "Could not be read").slice(0, 120),
      lastOkAt: lastOk ? lastOk.t : null,
      okRate: Math.round((recent.filter((r) => r.ok).length / recent.length) * 100),
      check: priceCheck && priceCheck.shops && priceCheck.shops[s.retailer] ? { ...priceCheck.shops[s.retailer], at: priceCheck.at } : null,
    };
  });
  shops.sort((a, b) => Number(a.ok) - Number(b.ok) || a.retailer.localeCompare(b.retailer));
  const at = shops.reduce((m, s) => (s.at > m ? s.at : m), "");
  return {
    at: at || null,
    shops,
    sources: {
      sets: sets ? { at: sets.at || null, errors: (sets.errors || []).slice(0, 3).map(String) } : null,
      ebayAt: marketUpdated || null,
      singlesAt: singlesUpdated || null,
    },
  };
}

// What is wrong, if anything: returns a short sentence, or null when all is well.
export function problemWith(health, now = Date.now()) {
  if (!health || !health.at) return null;
  const hours = (now - new Date(health.at).getTime()) / 3.6e6;
  if (hours > STALE_HOURS) return `Prices have not been updated for ${Math.floor(hours)} hours. The scraper may have stopped.`;
  const shops = health.shops || [];
  const bad = shops.filter((s) => !s.ok);
  const wrong = shops.filter((s) => s.check && s.check.state === "wrong");
  if (wrong.length) return `${wrong.map((s) => s.retailer).join(", ")} ${wrong.length === 1 ? "shows" : "show"} a different price on ${wrong.length === 1 ? "its" : "their"} own page than the one the app has. Prices for ${wrong.length === 1 ? "it" : "them"} may be wrong.`;
  if (shops.length >= 4 && bad.length * 2 >= shops.length) return `${bad.length} of ${shops.length} shops could not be read on the last run.`;
  return null;
}
