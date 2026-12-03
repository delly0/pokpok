// The full release list: sets found automatically (src/sets.generated.js, written by scripts/sets.mjs)
// plus the few hand-written entries in src/data.js. Pure JS so the site, the scripts and the API can all import it.
import { releases as hand } from "./data.js";
import { generatedSets } from "./sets.generated.js";

const SERIES_NAME = "mega evolution"; // the base set shares its name with the whole series

const lower = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function buildReleases(handList, generated) {
  const used = new Set();
  const out = generated.map((g) => {
    const overlay = handList.find((h) => h.id === g.id) || {};
    if (overlay.id) used.add(overlay.id);
    const date = g.auDate || g.date;
    const notes = [
      overlay.notes,
      g.auDate && g.auDate !== g.date ? `Global date ${g.date}; Australian shops list ${g.auDate}.` : "",
      g.conflict ? `Sources disagree: ${g.conflict.serebii} (Serebii) vs ${g.conflict.pokemontcgio} (pokemontcg.io).` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const base = lower(g.name);
    return {
      id: g.id,
      name: g.name,
      type: overlay.type || g.type,
      region: overlay.region || "GLOBAL",
      date,
      confirmed: g.confirmed,
      notes,
      products: overlay.products || [],
      links: overlay.links || [{ label: "English set list (Serebii)", url: "https://www.serebii.net/card/english.shtml" }],
      image: overlay.image,
      listings: overlay.listings || [],
      ...(base === SERIES_NAME ? { weakKeywords: [base] } : { keywords: [base] }),
    };
  });
  for (const h of handList) if (!used.has(h.id)) out.push(h);
  return out;
}

export const releases = buildReleases(hand, generatedSets);
