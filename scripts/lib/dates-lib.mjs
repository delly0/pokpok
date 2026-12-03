// Reads release dates out of a Bulbapedia expansions table (HTML) and compares them with src/data.js.
// Pure functions, no network. Dates there are English/international dates; Australian dates can differ.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DATE_RE = new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2}),\\s+(\\d{4})\\b`, "i");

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
