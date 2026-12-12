// Price accuracy check: compares the price the catalogue feed gave with the price the shop's own product page shows.
// A wrong feed price (like US dollars shown to a US server) would otherwise go unnoticed.

// Up to `perShop` products per shop: cheapest-looking in-stock standard products, different kinds first.
export function pickSamples(byRelease, perShop = 2) {
  const byShop = new Map();
  for (const rows of Object.values(byRelease)) {
    for (const l of rows) {
      if (!l.url || typeof l.price !== "number" || !/^https?:\/\//.test(l.url)) continue;
      if (l.status !== "selling" && l.status !== "preorder") continue;
      const list = byShop.get(l.retailer) || [];
      list.push(l);
      byShop.set(l.retailer, list);
    }
  }
  const out = [];
  for (const [retailer, rows] of byShop) {
    rows.sort((a, b) => b.price - a.price || a.url.localeCompare(b.url)); // dearest first: a currency slip is easiest to see
    const seen = new Set();
    const picked = [];
    for (const l of rows) {
      if (seen.has(l.label)) continue;
      seen.add(l.label);
      picked.push(l);
      if (picked.length >= perShop) break;
    }
    out.push(...picked.map((l) => ({ retailer, url: l.url, label: l.label, feed: l.price })));
  }
  return out;
}

// Same price, allowing a couple of cents or a small rounding difference.
export const samePrice = (feed, page) => Math.abs(feed - page) <= Math.max(1, feed * 0.03);

// results: [{ retailer, url, label, feed, page|null, error? }] -> per-shop summary
export function summariseCheck(results) {
  const shops = {};
  for (const r of results) {
    const s = (shops[r.retailer] = shops[r.retailer] || { checked: 0, matched: 0, off: [], unread: 0 });
    if (typeof r.page !== "number") { s.unread++; continue; }
    s.checked++;
    if (samePrice(r.feed, r.page)) s.matched++;
    else s.off.push({ label: r.label, url: r.url, feed: r.feed, page: r.page });
  }
  for (const s of Object.values(shops)) {
    // Wrong only when every page we could read disagrees. One odd page may just be a different variant.
    s.state = s.checked === 0 ? "unknown" : s.off.length === s.checked ? "wrong" : s.off.length ? "unsure" : "ok";
  }
  return shops;
}
