// Derived status and helpers. The data file only holds facts; status is
// worked out from the date and the retailer listings.

export const STATUS_LABELS = {
  announced: "Announced",
  preorder: "Preorder open",
  selling: "Selling",
  out_of_stock: "Selling, out of stock",
  released: "Released",
};

export const LISTING_LABELS = {
  preorder: "Preorder",
  selling: "In stock",
  out_of_stock: "Out of stock",
  sold_out_final: "Sold out",
  unknown: "Not checked",
};

export function todayISO(now = new Date()) {
  // Brisbane is UTC+10 with no daylight saving.
  const local = new Date(now.getTime() + 10 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

export function daysUntil(dateISO, today = todayISO()) {
  return Math.round((Date.parse(dateISO + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
}

export function statusOf(release, today = todayISO()) {
  const listings = release.listings || [];
  if (daysUntil(release.date, today) >= 0) {
    return listings.some((l) => l.status === "preorder") ? "preorder" : "announced";
  }
  if (listings.some((l) => l.status === "selling")) return "selling";
  if (listings.some((l) => l.status === "out_of_stock" || l.status === "sold_out_final")) return "out_of_stock";
  return "released";
}

// Product types in the order people think of them. Different types are different products, so they are never ranked against each other.
export const KIND_ORDER = ["Elite Trainer Box", "Booster Bundle", "Booster Box", "Booster Pack", "Ultra Premium Collection"];
const kindRank = (l) => {
  const i = KIND_ORDER.indexOf(l.label);
  return i === -1 ? KIND_ORDER.length : i;
};
// Same product type together (ETB, then bundle, box...), cheapest first inside each type.
export function groupedByKind(listings) {
  return cheapestFirst(listings).sort((a, b) => kindRank(a) - kindRank(b) || String(a.label || "").localeCompare(String(b.label || "")));
}

export function cheapestFirst(listings) {
  const gone = (l) => (l.status === "out_of_stock" || l.status === "sold_out_final" ? 1 : 0);
  return [...listings].sort((a, b) => {
    if (gone(a) !== gone(b)) return gone(a) - gone(b); // available first
    if (a.price == null && b.price == null) return 0;
    if (a.price == null) return 1;
    if (b.price == null) return -1;
    return a.price - b.price;
  });
}

export function formatDate(dateISO, long = true) {
  const d = new Date(dateISO + "T00:00:00Z");
  return d.toLocaleDateString("en-AU", {
    weekday: long ? "short" : undefined,
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function countdownText(dateISO, today = todayISO()) {
  const n = daysUntil(dateISO, today);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n > 1) return `In ${n} days`;
  if (n === -1) return "Yesterday";
  return `${-n} days ago`;
}

// Monday-first month grid. Returns an array of ISO dates or null padding.
export function monthGrid(year, month) {
  const first = new Date(Date.UTC(year, month, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = Array(offset).fill(null);
  for (let d = 1; d <= days; d++) {
    cells.push(`${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function monthLabel(year, month) {
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function groupByMonth(items) {
  const groups = [];
  for (const r of items) {
    const key = r.date.slice(0, 7);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = { key, year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) - 1, items: [] };
      groups.push(g);
    }
    g.items.push(r);
  }
  return groups;
}

export function searchUrl(release, site) {
  return `https://www.google.com/search?q=${encodeURIComponent(`${release.name} site:${site}`)}`;
}

// Plain-language meaning of each product type, for tooltips and the "What's inside" section.
export const KIND_HELP = {
  Expansion: "A full set of new cards, sold as packs, boxes and bundles.",
  "Booster Pack": "A single sealed pack of cards.",
  "Booster Bundle": "Several booster packs sold together.",
  "Booster Box": "A sealed box of booster packs (often 36).",
  "Elite Trainer Box": "A box with booster packs plus extras like sleeves, dice and counters.",
  "Ultra Premium Collection": "A big premium box with packs, special cards and collector items.",
  "Battle Deck": "A ready-to-play deck.",
  Tin: "A tin with some booster packs and a bonus card or item.",
  "Mini Tin": "A small tin with a couple of packs.",
  Collection: "A boxed set with booster packs plus bonus cards or items.",
  Blister: "A small sealed pack bundle with a bonus card.",
};
