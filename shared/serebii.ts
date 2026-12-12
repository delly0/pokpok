// Serebii's English and Japanese set lists announce sets months before card databases list them,
// so they are the source for dates that are still ahead. Pure parsing, no network.
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DATE_RE = new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "i");

const clean = (html: string) =>
  html
    .replace(/<sup[\s\S]*?<\/sup>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8212;|&mdash;/g, "—")
    .replace(/\s+/g, " ")
    .trim();

export function toISO(text: string): string | null {
  const m = DATE_RE.exec(text || "");
  if (!m) return null;
  const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
  return `${m[3]}-${String(mo).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
}

// Every table row with an exact date becomes { name, date }; the name is the cell that reads like a set title.
export function parseExpansionRows(html: string): { name: string; date: string }[] {
  const rows: { name: string; date: string }[] = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) ?? []).map(clean).filter(Boolean);
    const dateCell = cells.find((c) => toISO(c));
    if (!dateCell) continue;
    const name = cells.find((c) => !toISO(c) && /[a-z]{4}/i.test(c) && !/^(main series|special|expansion)/i.test(c) && c.length < 90);
    if (name) rows.push({ name, date: toISO(dateCell)! });
  }
  return rows;
}
