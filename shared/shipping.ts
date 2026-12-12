// Standard postage to Brisbane (QLD), read from each shop's own shipping page on 12 Dec 2026.
// flat = standard postage under the free-shipping limit, freeOver = order value that ships free.
// null = not stated on the page. Shops whose page did not say are not listed. Update when a shop changes its rates.
export type ShippingRule = { flat: number | null; freeOver: number | null };

export const SHIPPING: Record<string, ShippingRule> = {
  pokebox: { flat: 10, freeOver: 250 },
  gameology: { flat: 12, freeOver: null },
  collectiblemadness: { flat: null, freeOver: 175 },
  dropstore: { flat: 8.95, freeOver: 250 },
  aussealed: { flat: 10, freeOver: 250 },
  goodgames: { flat: 9, freeOver: 75 },
  cardbot: { flat: null, freeOver: 250 },
};

// What postage adds to an order of `price` from a shop. cost is null when it is not known.
export function postageFor(shopId: string, price: number, table = SHIPPING): { cost: number | null; text: string } {
  const s = table[shopId];
  if (!s || !(price > 0)) return { cost: null, text: "postage not known" };
  if (s.freeOver != null && price >= s.freeOver) return { cost: 0, text: "free postage" };
  if (s.flat != null) return { cost: s.flat, text: `A$${s.flat} postage` };
  return { cost: null, text: s.freeOver != null ? `postage unknown, free over A$${s.freeOver}` : "postage not known" };
}

// The delivered price: shelf price plus postage where it is known, otherwise the shelf price.
export const delivered = (shopId: string, price: number, table = SHIPPING): number => {
  const p = postageFor(shopId, price, table);
  return p.cost == null ? price : Math.round((price + p.cost) * 100) / 100;
};
