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
    id: "valentines-box-2027",
    keywords: ["valentines box", "valentine s box"],
    name: "Valentine's Day Box",
    type: "special",
    region: "GLOBAL",
    date: "2027-01-27",
    confirmed: false,
    notes: "First Valentine's Day themed TCG product. Reported by PokéBeach, not yet officially confirmed.",
    products: [{ name: "Valentine's Day Box", detail: "20 booster packs of 3 cards each, plus 5 sticker sheets" }],
    links: [{ label: "Report (Zatu)", url: "https://zatu.com/en-fr/blogs/news/pokemon-tcg-could-be-getting-its-first-valentine-s-day-set" }],
    listings: [],
  },
  {
    id: "pokemon-day-2027",
    keywords: ["pokemon day 2027", "pokemon day"],
    name: "Pokémon Day 2027 Collection",
    type: "promo",
    region: "US",
    date: "2027-01-29",
    confirmed: true,
    notes: "US retail date and US$14.99 price. AU date not checked yet.",
    products: [{ name: "Pokémon Day 2027 Collection", detail: "Stamped foil Pikachu promo, collectible coin, 3 booster packs, TCG Live code card" }],
    links: [{ label: "Announcement (ICv2)", url: "https://icv2.com/print/article/63870" }],
    listings: [],
  },
  {
    id: "flowing-fists",
    keywords: ["flowing fists"],
    name: "Mega Evolution: Flowing Fists",
    type: "main",
    region: "GLOBAL",
    date: "2027-02-05",
    confirmed: false,
    notes: "Sources disagree on 5 or 6 Feb 2027 for the English release. Features Mega Lucario Z. Confirm the AU date.",
    products: [],
    links: [
      { label: "Announcement (ICv2)", url: "https://icv2.com/articles/news/view/63927/the-pokemon-company-announced-mega-evolution-flowing-fists" },
      { label: "Release calendar (PokeCottage)", url: "https://pokecottage.com/pokemon-set-release-calendar" },
    ],
    listings: [],
  },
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
  {
    id: "pitch-black",
    keywords: ["pitch black"],
    name: "Mega Evolution: Pitch Black",
    type: "main",
    region: "GLOBAL",
    date: "2026-07-17",
    confirmed: true,
    notes: "",
    products: [],
    links: [{ label: "2026 calendar (ICv2)", url: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar" }],
    listings: [],
  },
  {
    id: "perfect-order",
    keywords: ["perfect order"],
    name: "Mega Evolution: Perfect Order",
    type: "main",
    region: "GLOBAL",
    date: "2026-03-20",
    confirmed: true,
    notes: "",
    products: [],
    links: [{ label: "2026 calendar (ICv2)", url: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar" }],
    listings: [],
  },
  {
    id: "ascended-heroes",
    keywords: ["ascended heroes"],
    name: "Mega Evolution: Ascended Heroes",
    type: "main",
    region: "GLOBAL",
    date: "2026-01-30",
    confirmed: true,
    notes: "",
    products: [],
    links: [{ label: "2026 calendar (ICv2)", url: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar" }],
    listings: [],
  },
  {
    id: "delta-reign",
    keywords: ["delta reign"],
    name: "Delta Reign",
    type: "main",
    region: "GLOBAL",
    date: "2026-11-06",
    confirmed: false,
    notes: "Date from the ICv2 2026 calendar (US/global). Check the AU date before relying on it.",
    products: [],
    links: [{ label: "2026 calendar (ICv2)", url: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar" }],
    listings: [],
  },
  {
    id: "chaos-rising",
    keywords: ["chaos rising"],
    name: "Chaos Rising",
    type: "main",
    region: "GLOBAL",
    date: "2026-05-22",
    confirmed: true,
    notes: "",
    products: [],
    links: [{ label: "2026 calendar (ICv2)", url: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar" }],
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
