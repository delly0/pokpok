// Standard postage to Brisbane (QLD) read from each shop's own shipping page on 12 Dec 2026.
// flat = standard postage under the free-shipping limit, freeOver = order value that ships free. null = not stated on the page.
// Shops are not listed when their page did not say. Update when a shop changes its rates.
export const SHIPPING = {
  "Pokébox": { flat: 10, freeOver: 250 },
  Gameology: { flat: 12, freeOver: null },
  "Collectible Madness": { flat: null, freeOver: 175 },
  Dropstore: { flat: 8.95, freeOver: 250 },
  "Aus Sealed": { flat: 10, freeOver: 250 },
  "Good Games": { flat: 9, freeOver: 75 },
  Cardbot: { flat: null, freeOver: 250 },
};

// What postage adds to an order of `price` from `retailer`: { cost, text }. cost is null when it is not known.
export function postageFor(retailer, price, table = SHIPPING) {
  const s = table[retailer];
  if (!s || !(price > 0)) return { cost: null, text: "postage not known" };
  if (s.freeOver != null && price >= s.freeOver) return { cost: 0, text: "free postage" };
  if (s.flat != null) return { cost: s.flat, text: `A$${s.flat} postage` };
  return { cost: null, text: s.freeOver != null ? `postage unknown, free over A$${s.freeOver}` : "postage not known" };
}

// Listings with the price replaced by price + postage where postage is known. `shelf` keeps the shop's own price.
export function withPostage(listings, table = SHIPPING) {
  return listings.map((l) => {
    if (typeof l.price !== "number") return l;
    const p = postageFor(l.retailer, l.price, table);
    return { ...l, shelf: l.price, post: p, price: p.cost == null ? l.price : Math.round((l.price + p.cost) * 100) / 100 };
  });
}
