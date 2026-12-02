// Release data with scraped retailer rows merged in. The scraper writes src/listings.json daily.
import { releases as base } from "./data.js";
import scraped from "./listings.json";

export const scrapedAt = scraped.updated;

export const releases = base.map((r) => {
  const fresh = scraped.byRelease[r.id] || [];
  const taken = new Set(fresh.map((l) => l.retailer));
  // Scraped rows replace hand-entered rows for the same shop.
  return { ...r, listings: [...fresh, ...(r.listings || []).filter((l) => !taken.has(l.retailer))] };
});
