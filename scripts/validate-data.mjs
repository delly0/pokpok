// Checks src/data.js for mistakes before you publish: duplicate ids, bad dates,
// unknown types, regions or statuses, and missing source links.
import { releases } from "../src/data.js";

const TYPES = new Set(["main", "special", "premium", "promo"]);
const REGIONS = new Set(["AU", "US", "JP", "GLOBAL"]);
const STATUSES = new Set(["preorder", "selling", "out_of_stock", "sold_out_final", "unknown"]);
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
  if (!r.source || !/^https?:\/\//.test(r.source)) errors.push(`${where}: missing or invalid source url`);
  for (const l of r.listings || []) {
    if (!STATUSES.has(l.status)) errors.push(`${where}: listing "${l.retailer}" has unknown status "${l.status}"`);
    if (l.price != null && typeof l.price !== "number") errors.push(`${where}: listing "${l.retailer}" price must be a number or null`);
    if (!l.url || !/^https?:\/\//.test(l.url)) errors.push(`${where}: listing "${l.retailer}" missing url`);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`OK: ${releases.length} releases validated`);
