// Release data with scraped retailer rows merged in. The scraper writes src/listings.json daily.
import { releases as base } from "./allReleases.js";
import scraped from "./listings.json";
import market from "./market.json";
import singles from "./singles.json";

export const scrapedAt = scraped.updated;
export const marketAt = market.updated;
export const singlesInfo = { updated: singles.updated, fx: singles.fx || null };

export const releases = base.map((r) => {
  const fresh = scraped.byRelease[r.id] || [];
  const taken = new Set(fresh.map((l) => l.retailer));
  // Scraped rows replace hand-entered rows for the same shop.
  const ebay = (market.byRelease || {})[r.id] || null;
  const cards = (singles.byRelease || {})[r.id] || null;
  return { ...r, ebay, singles: cards, listings: [...fresh, ...(r.listings || []).filter((l) => !taken.has(l.retailer))] };
});
