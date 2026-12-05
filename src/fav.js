// Favourite Pokémon: matching names against card lists. Pure, shared by the site, the alert job and the tests.

export const DEFAULT_FAVOURITES = ["Spinda", "Shuppet", "Shroomish", "Breloom", "Aron", "Gulpin", "Castform", "Psyduck", "Sableye", "Snom", "Wooper", "Espurr", "Clodsire", "Goomy", "Morelull", "Meowth"];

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
