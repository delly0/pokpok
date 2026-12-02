// Hand-seeded MVP data. Verify every entry against the official announcement
// or the retailer page before publishing; dates marked confirmed:false are rumours.
//
// type:    main | special | premium | promo
// region:  AU | US | JP | GLOBAL
// listings: one row per retailer. status is one of:
//   preorder | selling | out_of_stock | sold_out_final | unknown
// price is a number (AUD) or null when not checked yet.

export const releases = [
  {
    id: "valentines-box-2027",
    name: "Valentine's Day Box",
    type: "special",
    region: "GLOBAL",
    date: "2027-01-27",
    confirmed: false,
    notes: "20 booster packs of 3 cards plus 5 sticker sheets. Reported by PokéBeach, not officially confirmed.",
    source: "https://zatu.com/en-fr/blogs/news/pokemon-tcg-could-be-getting-its-first-valentine-s-day-set",
    listings: [],
  },
  {
    id: "pokemon-day-2027",
    name: "Pokémon Day 2027 Collection",
    type: "promo",
    region: "US",
    date: "2027-01-29",
    confirmed: true,
    notes: "Foil Pikachu promo, collectible coin, 3 booster packs, TCG Live code. US$14.99 retail. AU date not checked yet.",
    source: "https://icv2.com/print/article/63870",
    listings: [],
  },
  {
    id: "flowing-fists",
    name: "Mega Evolution: Flowing Fists",
    type: "main",
    region: "GLOBAL",
    date: "2027-02-05",
    confirmed: false,
    notes: "Sources disagree on 5 or 6 Feb 2027 (English). Features Mega Lucario Z. Confirm the AU date.",
    source: "https://icv2.com/articles/news/view/63927/the-pokemon-company-announced-mega-evolution-flowing-fists",
    listings: [],
  },
  {
    id: "mega-x-mega-parade",
    name: "MEGA x MEGA Parade",
    type: "special",
    region: "JP",
    date: "2027-02-19",
    confirmed: true,
    notes: "Japan's annual high-class pack featuring Mega Raichu X and Y.",
    source: "https://pokecottage.com/pokemon-set-release-calendar",
    listings: [],
  },
  {
    id: "30th-celebration-upc",
    name: "30th Celebration Ultra Premium Collection (Espeon)",
    type: "premium",
    region: "AU",
    date: "2026-11-06",
    confirmed: true,
    notes: "EB Games AU preorders were limited to 1 per customer.",
    source: "https://www.ebgames.com.au/product/other/378902-pokemon-tcg-30th-celebration-ultra-premium-collection-espeon",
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
    name: "30th Celebration",
    type: "main",
    region: "GLOBAL",
    date: "2026-09-16",
    confirmed: true,
    notes: "First simultaneous worldwide release. Very large print run; resale spiked then singles dropped quickly.",
    source: "https://icv2.com/print/article/63400",
    listings: [],
  },
  {
    id: "pitch-black",
    name: "Mega Evolution: Pitch Black",
    type: "main",
    region: "GLOBAL",
    date: "2026-07-17",
    confirmed: true,
    notes: "",
    source: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar",
    listings: [],
  },
  {
    id: "perfect-order",
    name: "Mega Evolution: Perfect Order",
    type: "main",
    region: "GLOBAL",
    date: "2026-03-20",
    confirmed: true,
    notes: "",
    source: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar",
    listings: [],
  },
  {
    id: "ascended-heroes",
    name: "Mega Evolution: Ascended Heroes",
    type: "main",
    region: "GLOBAL",
    date: "2026-01-30",
    confirmed: true,
    notes: "",
    source: "https://icv2.com/articles/news/view/61079/pokemon-tcg-2026-product-calendar",
    listings: [],
  },
];

export const asOf = "2026-12-02";
