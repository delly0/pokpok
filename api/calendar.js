// A live calendar feed. /calendar.ics gives every release; /calendar.ics?watch=id1,id2 only those releases.
// Phones and calendar apps re-read it on their own, so dates stay current without doing anything.
import { releases } from "../src/allReleases.js";
import { buildIcs, releaseEvents } from "../src/ics.js";

export default function handler(req, res) {
  const raw = String(req.query.watch || "");
  const ids = raw ? raw.split(",").map((s) => s.trim()).filter((s) => s && s.length <= 80).slice(0, 200) : null;
  const language = req.query.language ? String(req.query.language) : null;
  let list = releases;
  if (language) list = list.filter((r) => r.language === language);
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
  res.status(200).send(buildIcs(releaseEvents(list, ids), ids ? "pokpok: my releases" : "pokpok releases"));
}
