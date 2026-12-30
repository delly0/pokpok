// Pure helpers for reading a Shopify shop's catalogue (/collections/<name>/products.json)
// and turning it into offers for the sets we track. No network here, so it is all testable offline.
import { norm, round2, slug } from "./text";
import type { Shop } from "./shops";

export type OfferStatus = "selling" | "preorder" | "out_of_stock";

export type Offer = {
  id: string; // shop id + product handle
  shopId: string;
  retailer: string;
  setKey: string;
  itemKey: string;
  kind: string;
  name: string;
  title: string;
  url: string;
  price: number; // AUD
  was?: number;
  status: OfferStatus;
  image?: string;
  releaseDate?: string;
};

export type MatchSet = { key: string; lang: "en" | "ja"; keywords: string[]; weak?: boolean };

// Things that are not sealed Pokémon product: singles, graded slabs, accessories.
const NOT_SEALED =
  /\b(psa|bgs|cgc|graded|slab|single|singles|sleeves?|binder|deck box|playmat|portfolio|toploader|top loader|plush|figure|keychain|pin|poster|code card|korean|chinese|indonesian|thai)\b/;

// Order matters: the first match wins, so more specific kinds come first.
const KINDS: [string, RegExp][] = [
  ["Case", /\b(case|carton)\b/],
  ["Display", /(?<!booster )\bdisplay\b/],
  ["Ultra Premium Collection", /\bultra premium\b|\bupc\b/],
  ["Elite Trainer Box", /\belite trainer box\b|\betb\b/],
  ["Booster Bundle", /\bbooster bundle\b/],
  // 18 packs: its own product, so it never sets the full box's lowest or average price.
  ["Half Booster Box", /\bhalf (booster )?(box|display)\b|\bbooster (box|display) half\b|^(?=.*\b(box|display)\b).*\b18 (booster )?packs?\b/],
  ["Booster Box", /\bbooster (box|display)\b|\bdisplay box\b|\b36 (booster )?packs?\b/],
  ["Build & Battle", /\bbuild (and|&)? ?battle\b/],
  ["Battle Deck", /\bbattle deck\b|\bstarter (deck|set)\b|\bdeck set\b/],
  ["Mini Tin", /\bmini tins?\b/],
  ["Tin", /\btins?\b/],
  ["Blister", /\bblisters?\b|\b3 pack\b|\bthree pack\b/],
  ["Booster Pack", /\bbooster packs?\b|\bsleeved booster\b/],
  ["Collection", /\bcollection\b|\bpremium\b|\bbox set\b|\bbox\b/],
];

// Kinds that are the same product in every shop, so shops can be compared and averaged.
export const STANDARD_KINDS = new Set(["Elite Trainer Box", "Booster Bundle", "Booster Box", "Half Booster Box", "Booster Pack", "Ultra Premium Collection", "Build & Battle"]);

export const KIND_ORDER = ["Booster Box", "Half Booster Box", "Elite Trainer Box", "Booster Bundle", "Ultra Premium Collection", "Booster Pack", "Build & Battle", "Collection", "Tin", "Mini Tin", "Blister", "Battle Deck"];

const FOREIGN = /\b(japanese|japan|jp|import|imported)\b/g;

export function languageOf(title: string, tags: string[] = []): "en" | "ja" | "other" {
  const hay = norm(`${title} ${tags.join(" ")}`);
  if (/\b(chinese|korean|thai|indonesian)\b/.test(hay)) return "other";
  return /\b(japanese|japan|jp)\b/.test(hay) ? "ja" : "en";
}

export function classify(title: string, tags: string[] = [], productType = ""): string | null {
  const hay = norm(`${title} ${tags.join(" ")} ${productType}`).replace(FOREIGN, " ");
  if (NOT_SEALED.test(hay)) return null;
  const t = norm(title).replace(FOREIGN, " ");
  for (const [kind, re] of KINDS) {
    if (!re.test(t)) continue;
    // "Booster Pack Art Set (4 Packs)" is a bundle of packs, not one pack: it must not share the single pack's price.
    if (kind === "Booster Pack" && MULTI_PACK.test(t)) return "Collection";
    return kind;
  }
  return null;
}
const MULTI_PACK = /\b(art set|(?:[2-9]|\d{2,}|two|three|four|five|six|eight|ten)[ -]?(?:x[ -]?)?(?:booster[ -]?)?packs?)\b/;

// A set matches when one of its keywords appears in the title as whole words; the longest keyword wins,
// so "30th celebration classic collection" beats "30th celebration". Weak sets (named like a whole series,
// e.g. "Mega Evolution") are only used when nothing else matches.
export function matchSet(title: string, sets: MatchSet[], lang: "en" | "ja"): string | null {
  const t = ` ${norm(title).replace(FOREIGN, " ").replace(/\s+/g, " ")} `;
  for (const weak of [false, true]) {
    let best: { key: string; len: number } | null = null;
    for (const s of sets) {
      if (s.lang !== lang || Boolean(s.weak) !== weak) continue;
      for (const k of s.keywords) {
        if (k.length >= 4 && t.includes(` ${k} `) && (!best || k.length > best.len)) best = { key: s.key, len: k.length };
      }
    }
    if (best) return best.key;
  }
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : undefined;

// Shop descriptions often say "Release Date : 06-February-2027" (or 06/02/2027, day first in Australia).
export function parseReleaseDate(html: unknown): string | undefined {
  const text = String(html ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  let m = /release date\s*:?\s*(\d{1,2})(?:st|nd|rd|th)?[\s\-/,]+([a-z]{3,9})[\s\-/,]+(\d{4})/i.exec(text);
  if (m) {
    const mo = MONTHS.indexOf(m[2].toLowerCase().slice(0, 3));
    return mo >= 0 ? iso(Number(m[3]), mo + 1, Number(m[1])) : undefined;
  }
  m = /release date\s*:?\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/i.exec(text);
  return m ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : undefined;
}

const priceOf = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

export function parseCatalog(text: string): any[] | null {
  try {
    const data = JSON.parse(text);
    return Array.isArray(data?.products) ? data.products : null;
  } catch {
    return null;
  }
}

export function imageOf(p: any): string | undefined {
  const src = p?.images?.[0]?.src ?? p?.image?.src;
  if (typeof src !== "string" || !src.startsWith("https://")) return undefined;
  try {
    const u = new URL(src);
    if (u.hostname.endsWith("cdn.shopify.com")) u.searchParams.set("width", "480");
    return u.toString();
  } catch {
    return undefined;
  }
}

export const cleanTitle = (t: string): string =>
  String(t)
    .replace(/\([^)]*\)/g, " ")
    .replace(/\bpok[eé]mon( tcg| trading card game)?\b\s*[:\-–]?/gi, " ")
    .replace(/\b(tcg|pre-?orders?|japanese|english)\b\s*[:\-–]?/gi, " ")
    .replace(/[-–]?\s*release date.*$/i, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–:|,]+|[\s\-–:|,]+$/g, "")
    .slice(0, 70);

const SERIES = /\b(mega evolution|scarlet (?:&|and) violet|sword (?:&|and) shield|sun (?:&|and) moon|(?:me|sv|swsh|sm)\s?\d{1,2}(?:\.\d)?)\b\s*[:\-–]?/gi;
const NUMBER_WORDS: Record<string, string> = { two: "2", three: "3", four: "4", five: "5", six: "6", eight: "8", ten: "10" };

// The name an item is shown and grouped under. Shops word the same product differently
// ("Mega Evolution Flowing Fists Three-Booster Blister", "Flowing Fists 3 Booster Blister"), so the series,
// the set's own name and number spelling are taken out: both become "3 Booster Blister".
export function itemName(title: string, setWords: string[] = []): string {
  let t = cleanTitle(title).replace(SERIES, " ");
  for (const w of [...setWords].sort((a, b) => b.length - a.length)) {
    if (w.length < 4) continue;
    t = t.replace(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s\\-:&]+")}\\b`, "gi"), " ");
  }
  t = t
    .replace(/\b(two|three|four|five|six|eight|ten)\b/gi, (m) => NUMBER_WORDS[m.toLowerCase()])
    .replace(/(\d)\s*-\s*(?=[a-z])/gi, "$1 ")
    .replace(/\bblister packs?\b/gi, "Blister")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–:|,&]+|[\s\-–:|,&]+$/g, "");
  return t.length >= 3 ? t : cleanTitle(title);
}

export const itemKeyFor = (setKey: string, kind: string, title: string, setWords: string[] = []): string =>
  STANDARD_KINDS.has(kind) ? `${setKey}|${slug(kind)}` : `${setKey}|${slug(itemName(title, setWords)).slice(0, 60)}`;

// Turns one catalogue page into offers for products that are sealed and match a tracked set.
export function extractOffers(products: any[], shop: Shop, sets: MatchSet[]): Offer[] {
  const out: Offer[] = [];
  for (const p of products) {
    if (!p?.handle || !p?.title) continue;
    const tags: string[] = Array.isArray(p.tags) ? p.tags : String(p.tags ?? "").split(",");
    const lang = languageOf(p.title, tags);
    if (lang === "other") continue;
    const kind = classify(p.title, tags, p.product_type);
    if (!kind || kind === "Display" || kind === "Case") continue; // multi-unit lots are not comparable
    const setKey = matchSet(p.title, sets, lang);
    if (!setKey) continue;
    const words = sets.find((s) => s.key === setKey)?.keywords ?? [];
    const variants = (Array.isArray(p.variants) ? p.variants : [])
      .map((v: any) => ({ price: priceOf(v.price), was: priceOf(v.compare_at_price), available: v.available === true }))
      .filter((v: any) => Number.isFinite(v.price));
    if (!variants.length) continue;
    const inStock = variants.filter((v: any) => v.available);
    const pool = inStock.length ? inStock : variants;
    const cheapest = pool.reduce((a: any, b: any) => (b.price < a.price ? b : a));
    const price = round2(cheapest.price);
    const preorder = /pre-?order/i.test(`${tags.join(" ")} ${p.title}`);
    const was = Number.isFinite(cheapest.was) && cheapest.was > price ? round2(cheapest.was) : undefined;
    const image = imageOf(p);
    const releaseDate = parseReleaseDate(`${p.title} ${p.body_html ?? ""}`);
    out.push({
      id: `${shop.id}:${p.handle}`,
      shopId: shop.id,
      retailer: shop.retailer,
      setKey,
      itemKey: itemKeyFor(setKey, kind, p.title, words),
      kind,
      name: STANDARD_KINDS.has(kind) ? kind : itemName(p.title, words),
      title: String(p.title).slice(0, 140),
      url: `${shop.origin}/products/${p.handle}`,
      price,
      ...(was ? { was } : {}),
      status: inStock.length ? (preorder ? "preorder" : "selling") : "out_of_stock",
      ...(image ? { image } : {}),
      ...(releaseDate ? { releaseDate } : {}),
    });
  }
  return out;
}
