// Checks src/data.js for mistakes before you publish.
import { readFileSync } from "node:fs";
import { releases } from "../src/allReleases.js";

import { generatedSets } from "../src/sets.generated.js";
const TYPES = new Set(["main", "special", "premium", "promo"]);
const REGIONS = new Set(["AU", "US", "JP", "GLOBAL"]);
const STATUSES = new Set(["preorder", "selling", "out_of_stock", "sold_out_final", "unknown"]);
const isUrl = (u) => typeof u === "string" && /^https?:\/\//.test(u);
const errors = [];
const seen = new Set();

for (const r of releases) {
  const where = `release "${r.id ?? r.name}"`;
  if (!r.id) errors.push(`${where}: missing id`);
  if (seen.has(r.id)) errors.push(`${where}: duplicate id`);
  seen.add(r.id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || Number.isNaN(Date.parse(r.date))) errors.push(`${where}: bad date "${r.date}"`);
  if (!TYPES.has(r.type)) errors.push(`${where}: unknown type "${r.type}"`);
  if (!REGIONS.has(r.region)) errors.push(`${where}: unknown region "${r.region}"`);
  if (typeof r.confirmed !== "boolean") errors.push(`${where}: confirmed must be true or false`);
  if (!Array.isArray(r.links) || r.links.length === 0) errors.push(`${where}: needs at least one link`);
  for (const l of r.links || []) if (!l.label || !isUrl(l.url)) errors.push(`${where}: bad link ${JSON.stringify(l)}`);
  for (const p of r.products || []) if (!p.name || !p.detail) errors.push(`${where}: product needs name and detail`);
  if (r.image && !isUrl(r.image)) errors.push(`${where}: image must be a url`);
  for (const l of r.listings || []) {
    if (!STATUSES.has(l.status)) errors.push(`${where}: listing "${l.retailer}" has unknown status "${l.status}"`);
    if (l.price != null && typeof l.price !== "number") errors.push(`${where}: listing "${l.retailer}" price must be a number or null`);
    if (!isUrl(l.url)) errors.push(`${where}: listing "${l.retailer}" missing url`);
  }
}

for (const g of generatedSets) if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date)) errors.push(`generated set "${g.id}": bad date`);
const targets = JSON.parse(readFileSync(new URL("../data/targets.json", import.meta.url), "utf8"));
const releaseIds = new Set(releases.map((r) => r.id));
const targetIds = new Set();
for (const t of targets) {
  const where = `target "${t.id}"`;
  if (!t.id || targetIds.has(t.id)) errors.push(`${where}: missing or duplicate id`);
  targetIds.add(t.id);
  if (!releaseIds.has(t.releaseId)) errors.push(`${where}: releaseId "${t.releaseId}" is not in src/data.js`);
  if (!t.retailer) errors.push(`${where}: missing retailer`);
  if (!isUrl(t.url)) errors.push(`${where}: bad url`);
  if (t.adapter && t.adapter !== "shopify") errors.push(`${where}: unknown adapter "${t.adapter}"`);
  if (t.adapter === "shopify" && !t.currency) errors.push(`${where}: shopify targets need a currency (e.g. AUD)`);
}

const shops = JSON.parse(readFileSync(new URL("../data/shops.json", import.meta.url), "utf8"));
const shopIds = new Set();
for (const sh of shops) {
  const where = `shop "${sh.id}"`;
  if (!sh.id || shopIds.has(sh.id)) errors.push(`${where}: missing or duplicate id`);
  shopIds.add(sh.id);
  if (!sh.retailer) errors.push(`${where}: missing retailer`);
  if (!/^https:\/\/[^/]+$/.test(sh.origin || "")) errors.push(`${where}: origin must be like https://shop.com.au (no trailing slash)`);
  if (!sh.currency) errors.push(`${where}: missing currency`);
  if (!Array.isArray(sh.paths) || !sh.paths.length || sh.paths.some((p) => !/^\/collections\/[a-z0-9-]+$/.test(p))) errors.push(`${where}: paths must look like /collections/pokemon-tcg`);
}
for (const r of releases) for (const k of r.keywords || []) if (!/^[a-z0-9 ]+$/.test(k)) errors.push(`release "${r.id}": keyword "${k}" must be lowercase letters, numbers and spaces`);

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`OK: ${releases.length} releases and ${targets.length} scrape targets and ${shops.length} shop catalogues validated`);
