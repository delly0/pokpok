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

// Verdicts need history: [[day, lowestInStock|null, lowestListed], ...] oldest first.
// Signals: price direction over the last 4 weeks, and how many shops have sold out.
export function verdictFor({ shopHistory, listings, kind, date, today }) {
  const pts = (shopHistory || []).map(([d, low, any]) => ({ d, v: low ?? any })).filter((p) => p.v != null);
  if (!pts.length) return { state: "gathering", days: 0, need: VERDICT_MIN_DAYS };
  const span = Math.round((Date.parse(pts[pts.length - 1].d) - Date.parse(pts[0].d)) / 864e5) + 1;
  if (span < VERDICT_MIN_DAYS) return { state: "gathering", days: span, need: VERDICT_MIN_DAYS - span };

  const last = pts[pts.length - 1];
  const target = Date.parse(last.d) - 28 * 864e5;
  const ref = pts.reduce((best, p) => (Math.abs(Date.parse(p.d) - target) < Math.abs(Date.parse(best.d) - target) ? p : best), pts[0]);
  const change = ((last.v - ref.v) / ref.v) * 100;

  const rows = (listings || []).filter((l) => l.label === kind && typeof l.price === "number");
  const open = rows.filter((l) => AVAILABLE(l.status)).length;
  const soldShare = rows.length >= 2 ? 1 - open / rows.length : 0;
  const left = daysUntil(date, today);

  if (soldShare >= 0.5) return { state: "sellout", reason: `${rows.length - open} of ${rows.length} shops are already sold out.` };
  if (rows.length >= 2 && open <= 1 && left <= 21) return { state: "sellout", reason: "Only one shop still has it." };
  if (change >= 5) return { state: "buy", reason: `The cheapest price is up ${Math.round(change)}% in 4 weeks.` };
  if (change <= -5 && left > 7) return { state: "wait", reason: `The cheapest price is down ${Math.round(-change)}% in 4 weeks and still falling.` };
  if (left > 28) return { state: "wait", reason: "Prices are steady and release is more than 4 weeks away, so there is no rush." };
  return { state: "steady", reason: "Prices and stock are steady. Buy when you are ready." };
}

export const VERDICT_TEXT = {
  buy: "Buy now",
  wait: "Wait",
  sellout: "Likely to sell out",
  steady: "No strong signal",
  gathering: "Collecting data",
};
