// Pure helpers for reading a Shopify shop's product catalogue (/collections/<name>/products.json).
// One request returns up to 250 products, so a whole shop is a handful of requests instead of one per product.
// No network here, so everything can be tested offline.

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Things that are not sealed Pokémon product: singles, graded slabs, accessories, other languages.
const NOT_SEALED =
  /\b(psa|bgs|cgc|graded|slab|single|singles|sleeves?|binder|deck box|playmat|portfolio|toploader|top loader|plush|figure|keychain|pin|poster|code card|japanese|korean|chinese|indonesian|thai)\b/;

// Order matters: the first match wins, so more specific kinds come first.
const KINDS = [
  ["Case", /\b(case|carton)\b/],
  ["Display", /(?<!booster )\bdisplay\b/], // tin, bundle or collection displays: many units, not comparable to one box
  ["Ultra Premium Collection", /\bultra premium\b|\bupc\b/],
  ["Elite Trainer Box", /\belite trainer box\b|\betb\b/],
  ["Booster Bundle", /\bbooster bundle\b/],
  ["Booster Box", /\bbooster (box|display)\b|\bdisplay box\b|\b36 (booster )?packs?\b/],
  ["Battle Deck", /\bbattle deck\b/],
  ["Mini Tin", /\bmini tins?\b/],
  ["Tin", /\btins?\b/],
  ["Blister", /\bblisters?\b|\b3 pack\b|\bthree pack\b/],
  ["Booster Pack", /\bbooster packs?\b|\bsleeved booster\b/],
  ["Collection", /\bcollection\b|\bpremium\b|\bbox set\b|\bbox\b/],
];

// Kinds that are the same product everywhere, so one row per shop is right. Everything else
// (collections, tins, blisters, decks) varies by product, so each product keeps its own row.
export const STANDARD_KINDS = new Set(["Elite Trainer Box", "Booster Bundle", "Booster Box", "Booster Pack", "Ultra Premium Collection"]);

const shortTitle = (t) =>
  String(t)
    .replace(/^pok[eé]mon( tcg)?\s*[:\-–]?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

export function classify(title, tags = [], productType = "") {
  const hay = norm(`${title} ${[].concat(tags).join(" ")} ${productType}`);
  if (NOT_SEALED.test(hay)) return null;
  const t = norm(title);
  for (const [kind, re] of KINDS) if (re.test(t)) return kind;
  return null;
}

// A release matches when its keywords appear in the product title; the longest keyword wins,
// so "30th celebration ultra premium collection" beats "30th celebration".
// weakKeywords are only used when nothing else matches (the base "Mega Evolution" set is named like the whole series).
export function matchRelease(title, releases) {
  const t = ` ${norm(title)} `;
  for (const field of ["keywords", "weakKeywords"]) {
    let best = null;
    for (const r of releases) {
      for (const k of r[field] || []) {
        const kw = norm(k);
        if (kw && t.includes(` ${kw} `) && (!best || kw.length > best.len)) best = { id: r.id, len: kw.length };
      }
    }
    if (best) return best.id;
  }
  return null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const iso = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);

// Shop descriptions often say "Release Date : 06-February-2027" (or 06/02/2027, day first in Australia).
export function parseReleaseDate(html) {
  const text = String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  let m = /release date\s*:?\s*(\d{1,2})(?:st|nd|rd|th)?[\s\-\/,]+([a-z]{3,9})[\s\-\/,]+(\d{4})/i.exec(text);
  if (m) {
    const mo = MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase().slice(0, 3)));
    return mo >= 0 ? iso(m[3], mo + 1, Number(m[1])) : null;
  }
  m = /release date\s*:?\s*(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/i.exec(text);
  return m ? iso(m[3], Number(m[2]), Number(m[1])) : null;
}

// Release dates Australian shops print in product descriptions, from the latest run of each shop:
// { releaseId: { "2027-02-06": numberOfShops } }. Product dates can differ from the set's date
// (a premium collection may come weeks later), so callers only use them to confirm a date or for one-off products.
export function shopDates(observations) {
  const lastRun = new Map();
  for (const o of observations) if (o.source === "catalog-run" && o.ok) lastRun.set(o.shopId, o.run);
  const seen = {};
  for (const o of observations) {
    if (o.source !== "catalog" || !o.releaseDate || lastRun.get(o.shopId) !== o.run) continue;
    ((seen[o.releaseId] ||= {})[o.releaseDate] ||= new Set()).add(o.shopId);
  }
  const out = {};
  for (const [id, byDate] of Object.entries(seen)) out[id] = Object.fromEntries(Object.entries(byDate).map(([d, shops]) => [d, shops.size]));
  return out;
}

// Catalogue prices are decimal strings ("129.99"), unlike the per-product .js endpoint which uses cents.
const priceOf = (v) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

export function parseCatalog(text) {
  try {
    const data = JSON.parse(text);
    return Array.isArray(data && data.products) ? data.products : null;
  } catch {
    return null;
  }
}

// Turns one catalogue page into rows for the products that match a release and are sealed product.
export function extractProducts(products, { shop, releases }) {
  const rows = [];
  for (const p of products) {
    if (!p || !p.handle || !p.title) continue;
    const tags = Array.isArray(p.tags) ? p.tags : String(p.tags || "").split(",");
    const kind = classify(p.title, tags, p.product_type);
    if (!kind || kind === "Display" || kind === "Case") continue; // multi-unit lots are not comparable
    const releaseId = matchRelease(p.title, releases);
    if (!releaseId) continue;
    const variants = (Array.isArray(p.variants) ? p.variants : [])
      .map((v) => ({ price: priceOf(v.price), available: v.available === true }))
      .filter((v) => Number.isFinite(v.price));
    if (!variants.length) continue;
    const inStock = variants.filter((v) => v.available);
    const pool = inStock.length ? inStock : variants;
    const price = Math.round(Math.min(...pool.map((v) => v.price)) * 100) / 100;
    const preorder = /pre-?order/i.test(`${tags.join(" ")} ${p.title}`);
    rows.push({
      id: `cat:${shop.id}:${p.handle}`,
      releaseId,
      retailer: shop.retailer,
      kind,
      label: STANDARD_KINDS.has(kind) ? kind : shortTitle(p.title),
      title: String(p.title).slice(0, 140),
      url: `${shop.origin}/products/${p.handle}`,
      price,
      currency: shop.currency,
      releaseDate: parseReleaseDate(p.body_html),
      status: inStock.length ? (preorder ? "preorder" : "selling") : "out_of_stock",
    });
  }
  return rows;
}

// Latest successful run per shop decides which products are current; one row per shop, release and kind
// (the cheapest in-stock one, otherwise the cheapest).
export function buildCatalogListings(observations) {
  const lastRun = new Map();
  for (const o of observations) if (o.source === "catalog-run" && o.ok) lastRun.set(o.shopId, o.run);
  const best = new Map();
  for (const o of observations) {
    if (o.source !== "catalog" || !o.ok || lastRun.get(o.shopId) !== o.run) continue;
    if (o.currency !== "AUD") continue;
    const key = `${o.retailer}|${o.releaseId}|${STANDARD_KINDS.has(o.kind) ? o.kind : o.id}`;
    const cur = best.get(key);
    const rank = (x) => (x.status === "out_of_stock" ? 1 : 0);
    if (!cur || rank(o) < rank(cur) || (rank(o) === rank(cur) && o.price < cur.price)) best.set(key, o);
  }
  return [...best.values()];
}
