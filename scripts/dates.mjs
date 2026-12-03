// Cross-checks release dates in src/data.js against Bulbapedia's expansions list and writes data/date-check.json.
// It only reports; dates in src/data.js are never changed automatically.
import { writeFile, mkdir } from "node:fs/promises";
import { releases } from "../src/data.js";
import { USER_AGENT, parseRobots, rulesFor, isAllowed } from "./lib/scrape-lib.mjs";
import { parseExpansionRows, compareDates } from "./lib/dates-lib.mjs";

const HOST = "https://bulbapedia.bulbagarden.net";
const API = `${HOST}/w/api.php?action=parse&page=${encodeURIComponent("List_of_Pokémon_Trading_Card_Game_expansions")}&prop=text&format=json&formatversion=2`;
const OUT = new URL("../data/date-check.json", import.meta.url);
const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };

async function save(result) {
  await mkdir(new URL("../data/", import.meta.url), { recursive: true });
  await writeFile(OUT, JSON.stringify({ checked: new Date().toISOString(), source: "Bulbapedia (English dates)", ...result }, null, 2) + "\n");
}

try {
  const rr = await fetch(`${HOST}/robots.txt`, { headers: { ...headers, Accept: "text/plain" } });
  if (rr.ok && !isAllowed(rulesFor(parseRobots(await rr.text())).rules, "/w/api.php?action=parse")) {
    await save({ ok: false, error: "Disallowed by robots.txt" });
    console.log("dates: disallowed by robots.txt, skipping");
    process.exit(0);
  }
  const res = await fetch(API, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = (await res.json())?.parse?.text;
  if (typeof html !== "string") throw new Error("unexpected response");
  const rows = parseExpansionRows(html);
  const today = new Date().toISOString().slice(0, 10);
  const { mismatches, unknown } = compareDates(rows, releases, today);
  await save({ ok: true, rowsRead: rows.length, mismatches, unknown });
  console.log(`dates: ${rows.length} rows, ${mismatches.length} mismatches, ${unknown.length} upcoming sets not in data.js`);
  for (const m of mismatches) console.log(`  MISMATCH ${m.id}: ours ${m.ours}, Bulbapedia ${m.theirs}`);
} catch (e) {
  await save({ ok: false, error: e.message });
  console.log("dates: could not check (" + e.message + ")");
}
