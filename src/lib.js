// Derived status and helpers. Status is computed from the date and the
// retailer listings so the data file only holds facts.

export const STATUS_LABELS = {
  announced: "Announced",
  preorder: "Preorder open",
  selling: "Selling",
  out_of_stock: "Selling, out of stock",
  released: "Released",
  unknown: "Unknown",
};

export const LISTING_LABELS = {
  preorder: "Preorder",
  selling: "In stock",
  out_of_stock: "Out of stock",
  sold_out_final: "Sold out",
  unknown: "Not checked",
};

export function todayISO(now = new Date()) {
  // Brisbane is UTC+10 with no daylight saving; keep dates in local calendar terms.
  const local = new Date(now.getTime() + 10 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

export function daysUntil(dateISO, today = todayISO()) {
  const a = Date.parse(today + "T00:00:00Z");
  const b = Date.parse(dateISO + "T00:00:00Z");
  return Math.round((b - a) / 86400000);
}

export function statusOf(release, today = todayISO()) {
  const listings = release.listings || [];
  const past = daysUntil(release.date, today) < 0;
  if (!past) {
    return listings.some((l) => l.status === "preorder") ? "preorder" : "announced";
  }
  if (listings.length === 0) return "released";
  if (listings.some((l) => l.status === "selling")) return "selling";
  if (listings.some((l) => l.status === "out_of_stock" || l.status === "sold_out_final")) return "out_of_stock";
  return "released";
}

export function cheapestFirst(listings) {
  return [...listings].sort((a, b) => {
    if (a.price == null && b.price == null) return 0;
    if (a.price == null) return 1;
    if (b.price == null) return -1;
    return a.price - b.price;
  });
}

export function formatDate(dateISO) {
  const d = new Date(dateISO + "T00:00:00Z");
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function countdownText(dateISO, today = todayISO()) {
  const n = daysUntil(dateISO, today);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n > 1) return `In ${n} days`;
  return `${-n} days ago`;
}

// Build an .ics file so releases show up in Google or Apple Calendar.
export function buildICS(releases) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pokemon Release Radar//EN", "CALSCALE:GREGORIAN"];
  for (const r of releases) {
    const d = r.date.replace(/-/g, "");
    const next = new Date(Date.parse(r.date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10).replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${r.id}@release-radar`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`,
      `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${escapeICS(r.name)}${r.confirmed ? "" : " (unconfirmed)"}`,
      `DESCRIPTION:${escapeICS(r.notes || "")}`,
      "BEGIN:VALARM",
      "TRIGGER:-P1D",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeICS(r.name)} releases tomorrow`,
      "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

function escapeICS(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}
