// Deal score and "when to buy" verdict. Pure functions: the site, the tests and (later) the alert job can all use them.
import { daysUntil } from "./lib.js";

export const VERDICT_MIN_DAYS = 56; // about 8 weeks of daily readings before a verdict is shown
const AVAILABLE = (s) => s === "selling" || s === "preorder";

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// How far a shop's price sits below the middle of what the shops charge for the same product type.
// Needs at least 3 shops, otherwise there is nothing fair to compare against.
export function dealFor(listing, listings) {
  if (typeof listing.price !== "number" || !listing.label) return null;
  const peers = listings.filter((l) => l.label === listing.label && typeof l.price === "number" && l.status !== "sold_out_final");
  if (peers.length < 3) return null;
  const mid = median(peers.map((l) => l.price));
  const pct = Math.round(((mid - listing.price) / mid) * 100);
  const label = pct >= 15 ? "Great price" : pct >= 7 ? "Good price" : pct <= -15 ? "Pricey" : pct <= -7 ? "Above average" : "Typical price";
  return { pct, label, median: Math.round(mid * 100) / 100, shops: peers.length };
}

// How much eBay sellers ask over the cheapest in-stock shop price for the same product type.
// eBay prices are asking prices without postage, so this is a rough measure of hype, not a profit figure.
export function markupFor(listings, kind, ebayKind) {
  if (!ebayKind || typeof ebayKind.median !== "number") return null;
  const shop = (listings || []).filter((l) => l.label === kind && AVAILABLE(l.status) && typeof l.price === "number").sort((a, b) => a.price - b.price)[0];
  if (!shop) return null;
  return { pct: Math.round(((ebayKind.median - shop.price) / shop.price) * 100), shop: shop.price, retailer: shop.retailer, ebay: ebayKind.median, listings: ebayKind.count };
}

// "When to buy" read for one product type (ETB, bundle, box...). Signals that need no history (sold-out share,
// eBay premium) work from day one; the price trend needs two weeks and is only called a full read after 8 weeks.
// shopHistory: [[day, lowestInStock|null, lowestListed], ...] oldest first.
export const TREND_MIN_DAYS = 14;
export function verdictFor({ shopHistory, listings, kind, date, today, ebay = null }) {
  const pts = (shopHistory || []).map(([d, low, any]) => ({ d, v: low ?? any })).filter((p) => p.v != null);
  const span = pts.length ? Math.round((Date.parse(pts[pts.length - 1].d) - Date.parse(pts[0].d)) / 864e5) + 1 : 0;
  const early = span < VERDICT_MIN_DAYS;
  const base = { days: span, early };

  const rows = (listings || []).filter((l) => l.label === kind && typeof l.price === "number");
  if (!rows.length && !pts.length) return { ...base, state: "gathering", need: VERDICT_MIN_DAYS };
  const open = rows.filter((l) => AVAILABLE(l.status)).length;
  const soldShare = rows.length >= 2 ? 1 - open / rows.length : 0;
  const left = daysUntil(date, today);

  if (soldShare >= 0.5) return { ...base, state: "sellout", reason: `${rows.length - open} of ${rows.length} shops are already sold out.` };
  if (rows.length >= 2 && open <= 1 && left <= 21) return { ...base, state: "sellout", reason: "Only one shop still has it." };
  const mk = markupFor(listings, kind, ebay);
  if (mk && mk.pct >= 25 && mk.listings >= 3 && left <= 28) return { ...base, state: "buy", reason: `eBay sellers ask ${mk.pct}% over the cheapest shop price (A$${mk.shop} at ${mk.retailer}), which points to strong demand.` };

  if (span >= TREND_MIN_DAYS) {
    const last = pts[pts.length - 1];
    const target = Date.parse(last.d) - 28 * 864e5;
    const ref = pts.reduce((best, p) => (Math.abs(Date.parse(p.d) - target) < Math.abs(Date.parse(best.d) - target) ? p : best), pts[0]);
    const change = ((last.v - ref.v) / ref.v) * 100;
    const weeks = Math.max(1, Math.round((Date.parse(last.d) - Date.parse(ref.d)) / 6048e5));
    if (change >= 5) return { ...base, state: "buy", reason: `The cheapest price is up ${Math.round(change)}% in ${weeks} week${weeks > 1 ? "s" : ""}.` };
    if (change <= -5 && left > 7) return { ...base, state: "wait", reason: `The cheapest price is down ${Math.round(-change)}% in ${weeks} week${weeks > 1 ? "s" : ""} and still falling.` };
  }
  const note = span < TREND_MIN_DAYS ? ` Only ${span} day${span === 1 ? "" : "s"} of price history so far, so this is based on stock and eBay.` : "";
  if (left > 28) return { ...base, state: "wait", reason: `No sell-out or price-rise signs and release is more than 4 weeks away, so there is no rush.${note}` };
  return { ...base, state: "steady", reason: `No signs of a price rise or selling out. Buy when you are ready.${note}` };
}

export const VERDICT_TEXT = {
  buy: "Buy now",
  wait: "Wait",
  sellout: "Likely to sell out",
  steady: "No strong signal",
  gathering: "Collecting data",
};
