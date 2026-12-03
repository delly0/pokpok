// Hand-written extras only. Expansion names and dates come automatically (src/sets.generated.js).
// An entry here with the same id as an automatic set adds notes/products/links to it (its date is ignored).
// Other entries (one-off products) are shown as written.
//
// Hand-seeded data. Verify every entry against the official announcement or
// the retailer page before relying on it; confirmed:false means rumour/unclear.
//
// type:     main | special | premium | promo
// region:   AU | US | JP | GLOBAL
// products: what is in the box/pack, only facts from a source
// links:    { label, url } shown on the release page
// listings: retailer rows. status: preorder | selling | out_of_stock |
//           sold_out_final | unknown. price is AUD or null.
// image:    optional URL of your own/licensed product image; otherwise the
//           site draws a generated pack illustration.

export const releases = [
  {
    id: "mega-x-mega-parade",
    keywords: ["mega x mega parade"],
    name: "MEGA x MEGA Parade",
    type: "special",
    region: "JP",
    date: "2027-02-19",
    confirmed: true,
    notes: "Japan's annual high-class pack, featuring Mega Raichu X and Y.",
    products: [],
    links: [{ label: "Release calendar (PokeCottage)", url: "https://pokecottage.com/pokemon-set-release-calendar" }],
    listings: [],
  },
  {
    id: "30th-celebration-upc",
    keywords: ["30th celebration ultra premium collection", "30th celebration upc"],
    name: "30th Celebration Ultra Premium Collection (Espeon)",
    type: "premium",
    region: "AU",
    date: "2026-11-06",
    confirmed: true,
    notes: "EB Games AU preorders were limited to 1 per customer.",
    products: [
      {
        name: "Ultra Premium Collection (Espeon)",
        detail: "30 booster packs (29 30th Celebration + 1 Classic Collection pack with 3 etched cards), TCG Live code card",
      },
    ],
    links: [
      {
        label: "EB Games AU listing",
        url: "https://www.ebgames.com.au/product/other/378902-pokemon-tcg-30th-celebration-ultra-premium-collection-espeon",
      },
    ],
    listings: [
      {
        retailer: "EB Games AU",
        price: 439,
        status: "unknown",
        checked: "2026-12-02",
        url: "https://www.ebgames.com.au/product/other/378902-pokemon-tcg-30th-celebration-ultra-premium-collection-espeon",
      },
    ],
  },
  {
    id: "30th-celebration",
    keywords: ["30th celebration"],
    name: "30th Celebration",
    type: "main",
    region: "GLOBAL",
    date: "2026-09-16",
    confirmed: true,
    notes: "First simultaneous worldwide release. Large print run: resale spiked, then singles dropped quickly.",
    products: [
      { name: "Booster pack", detail: "5 foil cards (one of 30 Pikachu variants), 1 foil Basic Energy, 1 TCG Live code card" },
      { name: "Elite Trainer Box", detail: "9 booster packs" },
    ],
    links: [{ label: "Resale report (ICv2)", url: "https://icv2.com/print/article/63400" }],
    listings: [],
  },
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
