// eBay Browse API helpers (active listings on eBay Australia). No network here, so it can be tested offline.
// Sold prices are not available from this API, so everything here is "asking price right now".
import { classify, matchRelease } from "./catalog-lib.mjs";

export const EBAY_MARKETPLACE = "EBAY_AU";

export function tokenRequest(clientId, clientSecret) {
  return {
    url: "https://api.ebay.com/identity/v1/oauth2/token",
    init: {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials&scope=" + encodeURIComponent("https://api.ebay.com/oauth/api_scope"),
    },
  };
}

export function searchUrl(query, limit = 100) {
  const filter = "buyingOptions:{FIXED_PRICE},priceCurrency:AUD,conditionIds:{1000}"; // Buy It Now, brand new
  return `https://api.ebay.com/buy/browse/v1/item_summary/search?q=${encodeURIComponent(query)}&limit=${limit}&filter=${encodeURIComponent(filter)}`;
}

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : Math.round(((a[m - 1] + a[m]) / 2) * 100) / 100;
};

// Keeps only brand-new sealed product that matches the release, then summarises per product kind.
// Item price plus the cheapest shipping option is not used: shipping varies by buyer, so prices are item prices.
export function summariseListings(items, releaseId, releases) {
  const byKind = {};
  for (const it of items || []) {
    const title = it && it.title;
    const price = Number(it && it.price && it.price.value);
    if (!title || !Number.isFinite(price) || price <= 0 || (it.price.currency && it.price.currency !== "AUD")) continue;
    if (matchRelease(title, releases) !== releaseId) continue;
    const kind = classify(title, [], "");
    if (!kind) continue;
    (byKind[kind] ||= []).push({ title: String(title).slice(0, 120), price, url: it.itemWebUrl || null });
  }
  const out = {};
  for (const [kind, list] of Object.entries(byKind)) {
    list.sort((a, b) => a.price - b.price);
    out[kind] = { count: list.length, min: list[0].price, median: median(list.map((x) => x.price)), cheapest: list.slice(0, 3) };
  }
  return out;
}
