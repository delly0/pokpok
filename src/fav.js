// Favourite Pokémon: matching names against card lists. Pure, shared by the site, the alert job and the tests.

// Everyone picks their own, so nothing is preset.
export const DEFAULT_FAVOURITES = [];

export function cleanFavourites(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const x of list) {
    const name = String(x || "").replace(/\s+/g, " ").trim().slice(0, 30);
    const k = name.toLowerCase();
    if (!name || seen.has(k)) continue;
    seen.add(k);
    out.push(name);
    if (out.length >= 40) break;
  }
  return out;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (fav) => new RegExp(`(^|[^a-z0-9])${esc(fav.toLowerCase())}($|[^a-z0-9])`);

// "Team Rocket's Meowth ex" and "Mega Sableye ex" both match "Meowth" and "Sableye"; "Snorlax" does not match "Snom".
export const nameHasFavourite = (cardName, favs) => favs.some((f) => wordRe(f).test(String(cardName).toLowerCase()));

// Which favourites appear in a list of card names.
export function matchNames(names, favs) {
  const lower = (names || []).map((n) => String(n).toLowerCase());
  return favs.filter((f) => {
    const re = wordRe(f);
    return lower.some((n) => re.test(n));
  });
}

// cards: [[name, number, rarity, aud|null], ...]
export const favouriteCards = (cards, favs) => (cards || []).filter((c) => nameHasFavourite(c[0], favs));

// "Mega Sableye ex" -> "Sableye", "Team Rocket's Meowth" -> "Meowth", "Galarian Meowth V" -> "Meowth".
export function baseName(cardName) {
  return String(cardName)
    .replace(/^(team rocket's|marnie's|n's|lillie's|cynthia's|arven's|iono's|misty's|steven's|hop's|ethan's)\s+/i, "")
    .replace(/^(mega|primal|shadow|dark|light|alolan|galarian|hisuian|paldean|radiant|origin forme|black|white)\s+/i, "")
    .replace(/\s+(ex|gx|v|vmax|vstar|v-union|break|lv\.x|star|\u2606)$/i, "")
    .replace(/\s+(ex|gx|v|vmax|vstar)\s*$/i, "")
    .trim();
}

// Names to suggest while typing: the full Pokémon list when we have it, plus the names found on card lists.
export function buildSuggestions(pokemon, cardNameLists) {
  const set = new Map();
  for (const n of pokemon || []) set.set(n.toLowerCase(), n);
  for (const list of cardNameLists || []) for (const n of list || []) {
    const b = baseName(n);
    if (b && b.length <= 24 && !/\d/.test(b) && !set.has(b.toLowerCase())) set.set(b.toLowerCase(), b);
  }
  return [...set.values()].sort((a, b) => a.localeCompare(b));
}

export function suggest(typed, all, chosen, limit = 8) {
  const t = String(typed || "").trim().toLowerCase();
  if (t.length < 2) return [];
  const have = new Set((chosen || []).map((c) => c.toLowerCase()));
  const starts = [];
  const contains = [];
  for (const n of all) {
    const l = n.toLowerCase();
    if (have.has(l)) continue;
    if (l.startsWith(t)) starts.push(n);
    else if (l.includes(t)) contains.push(n);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}
