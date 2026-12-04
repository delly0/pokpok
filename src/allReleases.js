// The full release list: sets found automatically (src/sets.generated.js, written by scripts/sets.mjs)
// plus the few hand-written entries in src/data.js. Pure JS so the site, the scripts and the API can all import it.
import { releases as hand } from "./data.js";
import { generatedSets, shopDates, generatedProducts, generatedJpSets, details } from "./sets.generated.js";

const SERIES_NAME = "mega evolution"; // the base set shares its name with the whole series

const lower = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// shop: { releaseId: { date: numberOfShops } } read from Australian shop descriptions.
export function buildReleases(handList, generated, shop = {}, products = [], jpSets = [], detail = {}) {
  const used = new Set();
  const out = generated.map((g) => {
    const overlay = handList.find((h) => h.id === g.id) || {};
    if (overlay.id) used.add(overlay.id);
    const corroborated = (shop[g.id] || {})[g.date] >= 1; // an Australian shop prints the same date
    const notes = [
      overlay.notes,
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
      language: overlay.language || "English", // the English set list
      date: g.date,
      confirmed: g.confirmed || corroborated,
      notes,
      products: overlay.products || [],
      links: overlay.links || [{ label: "English set list (Serebii)", url: "https://www.serebii.net/card/english.shtml" }],
      image: overlay.image || (detail[g.id] || {}).image,
      kind: "Expansion", // a whole set of new cards, sold as boxes, packs and more
      contents: (detail[g.id] || {}).kinds,
      listings: overlay.listings || [],
      ...(base === SERIES_NAME ? { weakKeywords: [base] } : { keywords: [base] }),
    };
  });
  // Japanese sets (no keywords: Australian shops do not stock them under these names).
  for (const j of jpSets) {
    const overlay = handList.find((h) => h.id === j.id) || {};
    if (overlay.id) used.add(overlay.id);
    out.push({
      id: j.id,
      name: j.name,
      type: overlay.type || j.type,
      region: "JP",
      language: "Japanese",
      jpKeywords: [lower(j.name)], // used to recognise Japanese boxes in Australian shops
      date: j.date,
      confirmed: j.confirmed,
      notes: overlay.notes || "Japanese release; English and Australian dates come later.",
      products: overlay.products || [],
      links: overlay.links || [{ label: "Japanese set list (Serebii)", url: "https://www.serebii.net/card/japanese.shtml" }],
      listings: [],
    });
  }
  // One-off products found in Australian shops. A hand entry whose id or keywords match adds notes, contents and links.
  for (const p of products) {
    const nm = lower(p.name);
    const overlay = handList.find((h) => h.id === p.id || (h.keywords || []).some((k) => nm.includes(lower(k)))) || {};
    if (overlay.id) used.add(overlay.id);
    out.push({
      id: overlay.id || p.id,
      name: overlay.name || p.name,
      product: true, // found from shop listings; not a set
      type: overlay.type || "special",
      region: overlay.region || "AU",
      language: overlay.language || "English",
      date: p.date,
      confirmed: p.shops >= 2,
      notes: overlay.notes || "",
      products: overlay.products || [],
      links: overlay.links || [{ label: "Shop listing", url: p.url }],
      image: overlay.image || (detail[overlay.id || p.id] || detail[p.id] || {}).image,
      kind: overlay.kind || (detail[overlay.id || p.id] || detail[p.id] || {}).kind,
      contents: (detail[overlay.id || p.id] || detail[p.id] || {}).kinds,
      listings: overlay.listings || [],
      keywords: [...new Set([nm, ...(overlay.keywords || [])])],
    });
  }
  for (const h of handList) {
    if (used.has(h.id)) continue;
    // One-off products have no set list, so the shops' own date (most shops agree, then earliest) replaces the hand date.
    const votes = Object.entries(shop[h.id] || {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const base = votes.length ? { ...h, date: votes[0][0], confirmed: h.confirmed || votes[0][1] >= 2 } : h;
    out.push({ language: "English", ...base });
  }
  return out;
}

export const releases = buildReleases(hand, generatedSets, shopDates, generatedProducts, generatedJpSets, details);
