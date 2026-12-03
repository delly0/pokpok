// Reads release dates out of a Bulbapedia expansions table (HTML) and compares them with src/data.js.
// Pure functions, no network. Dates there are English/international dates; Australian dates can differ.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DATE_RE = new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "i");

const clean = (html) =>
  html
    .replace(/<sup[\s\S]*?<\/sup>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8212;|&mdash;/g, "—")
    .replace(/\s+/g, " ")
    .trim();

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function toISO(text) {
  const m = DATE_RE.exec(text || "");
  if (!m) return null;
  const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
  return `${m[3]}-${String(mo).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
}

// Every table row that has an exact date becomes { name, date }; the name is the cell that looks like a set title.
export function parseExpansionRows(html) {
  const rows = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map(clean).filter(Boolean);
    const dateCell = cells.find((c) => toISO(c));
    if (!dateCell) continue;
    const name = cells.find((c) => !toISO(c) && /[a-z]{4}/i.test(c) && !/^(main series|special|expansion)/i.test(c) && c.length < 90);
    if (name) rows.push({ name, date: toISO(dateCell) });
  }
  return rows;
}

export const slugify = (name) => norm(name).replace(/ /g, "-");

// api.pokemontcg.io /v2/sets -> [{ name, date }]; dates look like "2026/11/06".
export function parseApiSets(json) {
  const out = [];
  for (const s of (json && json.data) || []) {
    const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(s.releaseDate || "");
    if (s.name && m) out.push({ name: s.name, date: `${m[1]}-${m[2]}-${m[3]}`, series: s.series || null });
  }
  return out;
}

const SPECIAL = /celebration|heroes|prismatic|fates|black bolt|white flare|classic collection/i;

// Combines two independent lists of English release dates into the sets the site shows.
// Both agree -> confirmed. One source only -> confirmed only once the set is already out.
// They disagree -> Serebii's date (it announces earlier), marked unconfirmed.
export function mergeSets(listA, listB, { since = "2025-09-01", today }) {
  const byKey = new Map();
  const add = (list, src) => {
    for (const r of list) {
      if (r.date < since) continue;
      const key = norm(r.name);
      const cur = byKey.get(key) || { name: r.name.replace(/\s+/g, " ").trim(), dates: {} };
      cur.dates[src] = r.date;
      byKey.set(key, cur);
    }
  };
  add(listA, "a");
  add(listB, "b");
  const out = [];
  for (const [key, v] of byKey) {
    const { a, b } = v.dates;
    const date = a || b;
    const confirmed = a && b ? a === b : date <= today;
    out.push({
      id: slugify(v.name),
      name: v.name,
      type: SPECIAL.test(v.name) ? "special" : "main",
      date,
      confirmed,
      conflict: a && b && a !== b ? { serebii: a, pokemontcgio: b } : null,
    });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
}

// Compares scraped rows to our releases by keyword. Never changes data; only reports.
export function compareDates(rows, releases, today) {
  const mismatches = [];
  const matched = new Set();
  for (const r of releases) {
    for (const row of rows) {
      const n = ` ${norm(row.name)} `;
      if (!(r.keywords || []).some((k) => n.includes(` ${norm(k)} `))) continue;
      matched.add(row);
      if (row.date !== r.date) mismatches.push({ id: r.id, ours: r.date, theirs: row.date, name: row.name });
      break;
    }
  }
  const unknown = rows.filter((row) => !matched.has(row) && row.date >= today).map((row) => ({ name: row.name, date: row.date }));
  return { mismatches, unknown };
}

// Japanese sets still to come (or out within the last 30 days), from a Serebii-style table.
// Skips names that are already English sets. One source only, so these are never "confirmed" before release.
export function mergeJpSets(rows, englishNames, { today }) {
  const cutoff = new Date(Date.parse(today) - 30 * 864e5).toISOString().slice(0, 10);
  const skip = new Set(englishNames.map(norm));
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const key = norm(r.name);
    if (r.date < cutoff || skip.has(key) || seen.has(key) || key.length < 4) continue;
    seen.add(key);
    out.push({ id: "jp-" + slugify(r.name), name: r.name.replace(/\s+/g, " ").trim(), type: "main", date: r.date, confirmed: r.date <= today });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
}
