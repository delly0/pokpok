// Builds an iCalendar (.ics) feed of release days. Used by the website (download) and by /api/calendar (live subscription).
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const compact = (iso) => iso.replace(/-/g, "");
const nextDay = (iso) => new Date(Date.parse(iso + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);

// events: [{ id, name, date, note? }] as all-day events. Lines are folded at 75 characters as the format requires.
export function buildIcs(events, calName = "pokpok releases", stamp = new Date()) {
  const fold = (line) => (line.length <= 74 ? [line] : [line.slice(0, 74), ...fold(" " + line.slice(74))]);
  const dtstamp = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//pokpok//release radar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(calName)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H"];
  for (const e of events) {
    if (!e || !e.name || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || "")) continue;
    lines.push("BEGIN:VEVENT", `UID:${esc(e.id)}@pokpok`, `DTSTAMP:${dtstamp}`, `DTSTART;VALUE=DATE:${compact(e.date)}`, `DTEND;VALUE=DATE:${compact(nextDay(e.date))}`, `SUMMARY:${esc(e.name)}`);
    if (e.note) lines.push(`DESCRIPTION:${esc(e.note)}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}

export function releaseEvents(list, ids = null) {
  return list
    .filter((r) => !ids || ids.includes(r.id))
    .map((r) => ({ id: r.id, name: r.name + (r.language && r.language !== "English" ? ` (${r.language})` : ""), date: r.date, note: `${r.confirmed ? "" : "Date not confirmed yet. "}Details: https://pokpok-murex.vercel.app` }));
}
