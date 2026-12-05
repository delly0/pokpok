// Singles prices: what the individual cards of a set are worth, from the pokemontcg.io API (TCGplayer market prices in USD).
// Pure functions so they can be tested offline.

const norm = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

// apiSets: [{ id, name }]. Exact name wins; otherwise a single set whose name contains the release name. Ambiguous means no match.
export function matchSet(releaseName, apiSets) {
  const n = norm(releaseName);
  if (!n) return null;
  const exact = apiSets.filter((s) => norm(s.name) === n);
  if (exact.length === 1) return exact[0].id;
  if (exact.length > 1 || n.length < 8) return null;
  const contains = apiSets.filter((s) => norm(s.name).includes(n));
  return contains.length === 1 ? contains[0].id : null;
}

// The value of a card is its highest TCGplayer market price across finishes (the chase version).
export function cardUsd(card) {
  const prices = (card && card.tcgplayer && card.tcgplayer.prices) || {};
  let best = null;
  for (const p of Object.values(prices)) {
    const m = p && Number(p.market);
    if (Number.isFinite(m) && m > 0 && (best == null || m > best)) best = m;
  }
  return best;
}

export function summariseCards(cards, fx) {
  const priced = (cards || [])
    .map((c) => ({ name: c.name, number: c.number, rarity: c.rarity || null, usd: cardUsd(c) }))
    .filter((c) => c.usd != null)
    .map((c) => ({ ...c, aud: Math.round(c.usd * fx * 100) / 100 }))
    .sort((a, b) => b.aud - a.aud);
  const top = priced.slice(0, 10);
  // Every card, compact: [name, number, rarity, aud or null]. Used for favourite Pokémon, so unpriced cards stay in.
  const list = (cards || []).map((c) => {
    const usd = cardUsd(c);
    return [c.name, c.number, c.rarity || null, usd == null ? null : Math.round(usd * fx * 100) / 100];
  });
  return {
    list,
    cards: (cards || []).length,
    priced: priced.length,
    top: priced.slice(0, 8).map(({ name, number, rarity, aud }) => ({ name, number, rarity, aud })),
    top10: Math.round(top.reduce((s, c) => s + c.aud, 0) * 100) / 100,
    over10: priced.filter((c) => c.aud >= 10).length,
  };
}
