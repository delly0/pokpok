// Parsing for TCGCSV (tcgcsv.com), a free daily mirror of TCGplayer's catalogue and prices.
// Category 3 is Pokémon (English), 85 is Pokémon Japan. Prices are US dollars and converted to AUD by the caller.
import { norm, round2 } from "./text";
import { classify, STANDARD_KINDS } from "./catalog";

export const CATEGORY = { en: 3, ja: 85 } as const;
export type Lang = keyof typeof CATEGORY;

export type SetRow = {
  key: string; // "en:24831"
  lang: Lang;
  groupId: number;
  name: string;
  code: string;
  releaseDate: string; // YYYY-MM-DD
  keywords: string[];
  weak: boolean;
  kind: "main" | "special" | "promo" | "deck";
};

// "ME06: Delta Reign" -> "Delta Reign"
// Only a code-like prefix is removed (no spaces, short), so "Crown Zenith: Galarian Gallery" keeps its name.
export const cleanSetName = (name: string): string => name.replace(/^[A-Za-z0-9.&-]{1,8}:\s*/, "").trim();

// Sets named like a whole series match far too many shop titles, so they only match as a last resort.
const SERIES = new Set(["mega evolution", "scarlet violet", "sword shield", "sun moon", "black white"]);
const GENERIC = new Set(["promo", "promos", "base set", "energies", "miscellaneous", "world championship decks"]);

function setKind(raw: string, name: string): SetRow["kind"] {
  const n = norm(name);
  if (/\bpromos?\b|mcdonald|prize pack|trick or trade|league|championship|energies/.test(n)) return "promo";
  if (/\b(deck|starter set|battle academy|trainer kit)\b/.test(n)) return "deck";
  // Numbered main expansions carry a number in their prefix ("ME06:", "SV10:", "M7:"); the rest are special sets.
  return /^[A-Za-z]+\d+[a-z]?\s*:/.test(raw) && !/^[A-Za-z]+\d+[a-z]\s*:/.test(raw) ? "main" : "special";
}

// TCGCSV stamps old groups that have no real date (POP Series, vending machine cards) with the day it was
// fetched. Those would all look like they come out today, so they get a placeholder date instead.
export const UNDATED = "1990-01-01";

export function parseGroups(json: any, lang: Lang, now = Date.now()): SetRow[] {
  const rows: SetRow[] = [];
  const recent = new Date(now - 2 * 864e5).toISOString().slice(0, 10);
  const ahead = new Date(now + 864e5).toISOString().slice(0, 10);
  for (const g of json?.results ?? []) {
    if (!g?.groupId || !g?.name || !g?.publishedOn) continue;
    const name = cleanSetName(g.name);
    const published = String(g.publishedOn).slice(0, 10);
    const undated = published >= recent && published <= ahead && !/^\S{1,10}:/.test(g.name);
    const key = norm(name);
    if (!key) continue;
    rows.push({
      key: `${lang}:${g.groupId}`,
      lang,
      groupId: g.groupId,
      name,
      code: String(g.abbreviation ?? ""),
      releaseDate: undated ? UNDATED : published,
      keywords: GENERIC.has(key) ? [] : [key],
      weak: SERIES.has(key),
      kind: setKind(g.name, name),
    });
  }
  return rows;
}

export type CardRow = {
  productId: number;
  name: string;
  number: string;
  sort: number;
  rarity: string;
  type: string;
  image: string;
  url: string;
  usd: number | null;
  variant: string;
};

export type SealedRow = { productId: number; name: string; kind: string; image: string; usd: number | null; standard: boolean };

const ext = (p: any, name: string): string => (p.extendedData ?? []).find((e: any) => e.name === name)?.value ?? "";

// One price per product: the market price of its dearest printing (holofoil beats reverse beats normal),
// which is what collectors mean by "the price of the card".
export function priceIndex(json: any): Map<number, { usd: number; variant: string }> {
  const out = new Map<number, { usd: number; variant: string }>();
  for (const r of json?.results ?? []) {
    const usd = Number(r.marketPrice ?? r.midPrice ?? r.lowPrice);
    if (!Number.isFinite(usd) || usd <= 0) continue;
    const cur = out.get(r.productId);
    if (!cur || usd > cur.usd) out.set(r.productId, { usd: round2(usd), variant: String(r.subTypeName ?? "Normal") });
  }
  return out;
}

export const bigImage = (url: string): string => url.replace(/_200w\.jpg$/, "_in_1000x1000.jpg");

export function parseProducts(productsJson: any, pricesJson: any): { cards: CardRow[]; sealed: SealedRow[] } {
  const prices = priceIndex(pricesJson);
  const cards: CardRow[] = [];
  const sealed: SealedRow[] = [];
  for (const p of productsJson?.results ?? []) {
    if (!p?.productId || !p?.name) continue;
    const price = prices.get(p.productId);
    const number = ext(p, "Number");
    if (number) {
      const lead = parseInt(number.replace(/^[^0-9]*/, ""), 10);
      cards.push({
        productId: p.productId,
        name: String(p.name).replace(/\s+-\s+[A-Za-z0-9/\- ]+$/, "").trim(), // "Masquerain - 003/103" -> "Masquerain"
        number,
        sort: Number.isFinite(lead) ? lead : 9999,
        rarity: ext(p, "Rarity") || "Unknown",
        type: ext(p, "Card Type"),
        image: p.imageUrl ?? "",
        url: p.url ?? "",
        usd: price?.usd ?? null,
        variant: price?.variant ?? "Normal",
      });
    } else {
      if (/^code card/i.test(p.name)) continue;
      const kind = classify(p.name) ?? "Collection";
      if (kind === "Case" || kind === "Display") continue;
      if (/\b(exclusive|art bundle|half booster)\b/i.test(p.name)) continue; // US-only variants
      sealed.push({ productId: p.productId, name: p.name, kind, image: p.imageUrl ?? "", usd: price?.usd ?? null, standard: STANDARD_KINDS.has(kind) });
    }
  }
  cards.sort((a, b) => a.sort - b.sort || a.number.localeCompare(b.number));
  return { cards, sealed };
}
