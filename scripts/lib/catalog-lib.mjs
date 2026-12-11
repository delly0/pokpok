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
  /\b(psa|bgs|cgc|graded|slab|single|singles|sleeves?|binder|deck box|playmat|portfolio|toploader|top loader|plush|figure|keychain|pin|poster|code card|japanese|korean|chinese|indonesian|thai|import|imported)\b/;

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
    .replace(/^tcg\s*[:\-–]?\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

// Languages other than English that Australian shops mention in titles. Only Japanese product is kept (see extractProducts).
const LANGUAGES = [
  ["Japanese", /\bjapanese\b|\bjapan\b|\bjp\b/],
  ["Chinese", /\bchinese\b|\bsimplified chinese\b|\btraditional chinese\b/],
  ["Korean", /\bkorean\b/],
  ["Thai", /\bthai\b/],
  ["Indonesian", /\bindonesian\b/],
];

export function languageOf(title, tags = []) {
  const hay = norm(`${title} ${[].concat(tags).join(" ")}`);
  for (const [name, re] of LANGUAGES) if (re.test(hay)) return name;
  return "English";
}

// foreign: ignore the words that only mean "not English" (japanese, import), so a Japanese box can still be recognised as a box.
export function classify(title, tags = [], productType = "", foreign = false) {
  let hay = norm(`${title} ${[].concat(tags).join(" ")} ${productType}`);
  if (foreign) hay = hay.replace(/\b(japanese|japan|jp|chinese|korean|thai|indonesian|import|imported)\b/g, " ");
  if (NOT_SEALED.test(hay)) return null;
  const t = norm(title);
  for (const [kind, re] of KINDS) if (re.test(t)) return kind;
  return null;
}

// A release matches when its keywords appear in the product title; the longest keyword wins,
// so "30th celebration ultra premium collection" beats "30th celebration".
// weakKeywords are only used when nothing else matches (the base "Mega Evolution" set is named like the whole series).
export function matchRelease(title, releases, fields = ["keywords", "weakKeywords"]) {
  const t = ` ${norm(title)} `;
  for (const field of fields) {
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
function detailFields(p) {
  const c = parseContents(p.body_html);
  const out = {};
  const image = imageOf(p);
  if (image) out.image = image;
  if (c.packs) out.packs = c.packs;
  if (c.items.length) out.contents = c.items;
  return out;
}

export function extractProducts(products, { shop, releases }) {
  const rows = [];
  for (const p of products) {
    if (!p || !p.handle || !p.title) continue;
    const tags = Array.isArray(p.tags) ? p.tags : String(p.tags || "").split(",");
    // Japanese product is kept, but only when it matches a Japanese set by name (jpKeywords); other languages are dropped.
    const language = languageOf(p.title, tags);
    if (language !== "English" && language !== "Japanese") continue;
    const kind = classify(p.title, tags, p.product_type, language !== "English");
    if (!kind || kind === "Display" || kind === "Case") continue; // multi-unit lots are not comparable
    const releaseId = language === "English" ? matchRelease(p.title, releases) : matchRelease(p.title, releases, ["jpKeywords"]);
    if (!releaseId) continue;
    const variants = (Array.isArray(p.variants) ? p.variants : [])
      .map((v) => ({ price: priceOf(v.price), was: priceOf(v.compare_at_price), available: v.available === true }))
      .filter((v) => Number.isFinite(v.price));
    if (!variants.length) continue;
    const inStock = variants.filter((v) => v.available);
    const pool = inStock.length ? inStock : variants;
    const price = Math.round(Math.min(...pool.map((v) => v.price)) * 100) / 100;
    const preorder = /pre-?order/i.test(`${tags.join(" ")} ${p.title}`);
    // Some shops cross out the RRP ("was A$324"). It is kept so the app can compare with the real RRP of that product.
    const cheapest = pool.reduce((a, b) => (b.price < a.price ? b : a));
    // Only shops marked "rrp": true in data/shops.json are trusted for this: most shops cross out their own old price instead.
    const was = shop.rrp && Number.isFinite(cheapest.was) && cheapest.was > price ? Math.round(cheapest.was * 100) / 100 : null;
    rows.push({
      id: `cat:${shop.id}:${p.handle}`,
      ...(was ? { was } : {}),
      releaseId,
      retailer: shop.retailer,
      kind,
      label: STANDARD_KINDS.has(kind) ? kind : shortTitle(p.title),
      title: String(p.title).slice(0, 140),
      url: `${shop.origin}/products/${p.handle}`,
      price,
      currency: shop.currency,
      releaseDate: parseReleaseDate(p.body_html),
      ...(language !== "English" ? { language } : {}),
      ...detailFields(p),
      status: inStock.length ? (preorder ? "preorder" : "selling") : "out_of_stock",
    });
  }
  return rows;
}


// ---------- picture and contents ----------

// The first product photo, resized by the shop's own CDN so cards stay light.
export function imageOf(p) {
  const src = (Array.isArray(p.images) && p.images[0] && p.images[0].src) || (p.image && p.image.src) || null;
  if (!src || !/^https:\/\//.test(src)) return null;
  try {
    const u = new URL(src);
    if (/cdn\.shopify\.com$/.test(u.hostname)) u.searchParams.set("width", "480");
    return u.toString();
  } catch {
    return null;
  }
}

const ENTITIES = { "&amp;": "&", "&nbsp;": " ", "&#39;": "'", "&quot;": '"', "&eacute;": "é", "&rsquo;": "’", "&lsquo;": "‘", "&ndash;": "–", "&times;": "×" };
const ITEM_WORDS = /\b(booster packs?|packs?|promo|cards?|coins?|binder|sleeves?|dice|damage counters?|deck box|playmat|code card|tin|figure|pin|pins|badge|poster|stickers?|album|portfolio|marker|condition|plush|deck)\b/i;

// Marketing about the whole set rather than what is in this box ("Over 290 cards", "115+ cards in the expansion").
const NOISE = /^(over|more than|up to)\s+\d|^\d+\+\s|\b(you'?ll|you will|chances|so every|giving you)\b|\bcards? (across|in) the (full |base |main )?(set|expansion)|\bin the (main )?set\b/i;

// Reads what a box contains from a shop description: { packs, items }.
// Looks at list items first (most shops list contents as bullets), then at "includes ..." sentences.
export function parseContents(html) {
  const raw = String(html || "");
  const text = raw
    .replace(/<\/(li|p|div|h\d|tr)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? " ")
    .replace(/[ \t]+/g, " ");
  const lines = text.split("\n").map((l) => l.replace(/^[\s•\-–*·]+/, "").trim()).filter(Boolean);
  const hasCount = (l) => /\b\d+\b|\b(one|two|three|four|five|six|seven|eight|nine|ten|a|an)\b/i.test(l);
  const items = [];
  const seen = new Set();
  const push = (l) => {
    let t = l.replace(/\s+/g, " ").replace(/[.;,]+$/, "").trim().replace(/^(plus|and|also|with)\s+/i, "");
    t = t.charAt(0).toUpperCase() + t.slice(1);
    const key = t.toLowerCase();
    if (t.length < 3 || t.length > 90 || seen.has(key) || NOISE.test(t)) return;
    if (t.split(" ").length > 9 && /^[a-z]/.test(l.trim())) return; // a chopped-up marketing sentence
    seen.add(key);
    items.push(t);
  };
  // list items that look like contents
  const lis = (raw.match(/<li[\s\S]*?<\/li>/gi) || []).map((x) => x.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? " ").replace(/\s+/g, " ").trim());
  for (const l of lis) if (ITEM_WORDS.test(l) && hasCount(l)) push(l);
  // otherwise: "Includes: 9 booster packs, 65 sleeves and a dice set" style sentences
  if (!items.length) {
    for (const l of lines) {
      const m = /\b(?:includes?|contains?|comes with|inside)\b[:\s]*(.+)/i.exec(l);
      if (!m) continue;
      for (const part of m[1].split(/,|;|\band\b|\+/i)) if (ITEM_WORDS.test(part) && hasCount(part)) push(part);
    }
  }
  // total pack count: "36 booster packs", "contains 9 packs"
  let packs = null;
  for (const l of items.length ? items : lines) {
    const m = /\b(\d{1,3})\s*(?:x\s*)?(?:pok[eé]mon\s*(?:tcg\s*)?)?(?:booster\s*)?packs?\b/i.exec(l);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 100) {
      packs = Number(m[1]);
      break;
    }
  }
  return { packs, items: items.slice(0, 8) };
}

// ---------- one-off products that belong to no set (Valentine's box, Pokémon Day collection, ...) ----------

// Shop names carry noise ("Pokemon TCG:", "(Pre-Order)", "(Random Select)") that differs between shops.
export function cleanProductName(title) {
  return String(title)
    .replace(/\([^)]*\)/g, " ")
    .replace(/^pok[eé]mon( tcg)?\s*[:\-–]?\s*/i, "")
    .replace(/\bpok[eé]mon\s+tcg\b\s*[:\-–]?/gi, " ")
    .replace(/^\s*tcg\s*[:\-–]?\s+/i, "")
    .replace(/\bpre-?orders?\b/gi, " ")
    .replace(/[-–]?\s*release date.*$/i, " ")
    .replace(/[-–]?\s*\b(day\s*night|day|night)\b\s*$/i, " ")
    .replace(/\s*[-–]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 70);
}

// Sealed products that match no release but print a release date: candidates for the calendar.
export function extractCandidates(products, { shop, releases, today, path = "" }) {
  const cutoff = new Date(Date.parse(today) - 60 * 864e5).toISOString().slice(0, 10);
  const horizon = new Date(Date.parse(today) + 430 * 864e5).toISOString().slice(0, 10); // shop typos like year 3019
  const rows = [];
  for (const p of products) {
    if (!p || !p.handle || !p.title) continue;
    const tags = Array.isArray(p.tags) ? p.tags : String(p.tags || "").split(",");
    if (/\/all$/.test(path) && !/pok[eé]mon/i.test(`${p.title} ${tags.join(" ")} ${p.vendor || ""}`)) continue;
    const kind = classify(p.title, tags, p.product_type);
    if (!kind || kind === "Display" || kind === "Case") continue;
    if (languageOf(p.title, tags) !== "English") continue;
    // Products of a set stay with the set, except a set's Ultra Premium Collection, which is its own release.
    if (matchRelease(p.title, releases) && kind !== "Ultra Premium Collection") continue;
    const releaseDate = parseReleaseDate(`${p.title} ${p.body_html || ""}`); // some shops put the date in the title
    if (!releaseDate || releaseDate < cutoff || releaseDate > horizon) continue;
    const variants = (Array.isArray(p.variants) ? p.variants : []).filter((v) => priceOf(v.price) > 0);
    if (!variants.length) continue;
    const name = cleanProductName(p.title);
    if (norm(name).length < 4) continue;
    rows.push({
      id: `cand:${shop.id}:${p.handle}`,
      title: String(p.title).slice(0, 140),
      name,
      url: `${shop.origin}/products/${p.handle}`,
      releaseDate,
      kind,
      preorder: /pre-?order/i.test(`${tags.join(" ")} ${p.title}`),
      ...detailFields(p),
    });
  }
  return rows;
}

// Groups candidates from the latest run of each shop by cleaned name: { id, name, date, shops, url }.
// The date is the one most shops print (then the earliest). Nothing is kept past two months after release.
export function discoverProducts(observations, today) {
  const cutoff = new Date(Date.parse(today) - 60 * 864e5).toISOString().slice(0, 10);
  const horizon = new Date(Date.parse(today) + 430 * 864e5).toISOString().slice(0, 10);
  const lastRun = new Map();
  for (const o of observations) if (o.source === "catalog-run" && o.ok) lastRun.set(o.shopId, o.run);
  const groups = new Map();
  for (const o of observations) {
    if (o.source !== "catalog-candidate" || lastRun.get(o.shopId) !== o.run || o.releaseDate < cutoff || o.releaseDate > horizon) continue;
    const key = norm(o.name);
    const g = groups.get(key) || { name: o.name, dates: {}, shops: new Set(), url: o.url, preorder: false };
    (g.dates[o.releaseDate] ||= new Set()).add(o.shopId);
    g.shops.add(o.shopId);
    g.preorder ||= o.preorder;
    groups.set(key, g);
  }
  const out = [];
  for (const [key, g] of groups) {
    const best = Object.entries(g.dates).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))[0][0];
    out.push({ id: key.replace(/ /g, "-"), name: g.name, date: best, shops: g.shops.size, url: g.url });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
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
