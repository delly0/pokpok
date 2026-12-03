// Releases are found automatically (see src/allReleases.js and scripts/sets.mjs).
// Add an entry here only to attach extra notes, contents, links or an image to a release that already exists:
// use the same id (or a keyword that matches its name). Its date, type and region are always automatic.
//
// fields: id, name, keywords[], notes, products [{ name, detail }], links [{ label, url }], image (a URL you may use)
export const releases = [
];

export const asOf = "2026-12-02";

// Search links, not product links: they open a web search limited to the shop,
// so nothing is guessed. Replace with exact product URLs as you collect them.
export const retailerSearches = [
  { label: "EB Games AU", site: "ebgames.com.au" },
  { label: "Amazon AU", site: "amazon.com.au" },
  { label: "Pokémon Center", site: "pokemoncenter.com" },
  { label: "eBay AU", site: "ebay.com.au" },
];
