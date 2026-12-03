// Finds every English expansion and its release date automatically and writes src/sets.generated.js.
// Sources: Serebii's English set list (announces early) and the pokemontcg.io API (independent check).
// Australian dates come from shop product descriptions (data/observations.jsonl) and are added when present.
// If a source fails, the previous file is kept.
import { readFile, writeFile } from "node:fs/promises";
import { USER_AGENT, parseRobots, rulesFor, isAllowed } from "./lib/scrape-lib.mjs";
import { parseExpansionRows, parseApiSets, mergeSets } from "./lib/dates-lib.mjs";
import { auDates } from "./lib/catalog-lib.mjs";

const OUT = new URL("../src/sets.generated.js", import.meta.url);
const OBS = new URL("../data/observations.jsonl", import.meta.url);
const SEREBII = "https://www.serebii.net/card/english.shtml";
const API = "https://api.pokemontcg.io/v2/sets?orderBy=-releaseDate&pageSize=15&select=id,name,series,releaseDate";
const today = new Date(Date.now() + 10 * 3600e3).toISOString().slice(0, 10);

async function get(url, accept) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    return await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept }, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

const status = { at: new Date().toISOString(), errors: [] };
let a = [];
let b = [];
try {
  const u = new URL(SEREBII);
  const rr = await get(`${u.origin}/robots.txt`, "text/plain");
  const allowed = !rr.ok || isAllowed(rulesFor(parseRobots(await rr.text())).rules, u.pathname);
  if (!allowed) { status.errors.push("Serebii disallowed by robots.txt"); console.log("sets: Serebii disallowed by robots.txt"); }
  else {
    const res = await get(SEREBII, "text/html");
    if (!res.ok) throw new Error(`Serebii HTTP ${res.status}`);
    a = parseExpansionRows(await res.text());
  }
} catch (e) {
  status.errors.push("Serebii: " + e.message);
  console.log("sets: Serebii failed:", e.message);
}
try {
  const res = await get(API, "application/json");
  if (!res.ok) throw new Error(`pokemontcg.io HTTP ${res.status}`);
  b = parseApiSets(await res.json());
} catch (e) {
  status.errors.push("pokemontcg.io: " + e.message);
  console.log("sets: pokemontcg.io failed:", e.message);
}
console.log(`sets: Serebii ${a.length} rows, pokemontcg.io ${b.length} rows`);
Object.assign(status, { serebiiRows: a.length, apiRows: b.length });
const saveStatus = (extra) => writeFile(new URL("../data/sets-status.json", import.meta.url), JSON.stringify({ ...status, ...extra }, null, 2) + "\n");

const merged = mergeSets(a, b, { today });
// Safety: never replace a good list with an empty or tiny one.
if (merged.length < 5) {
  console.log("sets: too few sets found, keeping the existing file");
  await saveStatus({ wrote: false, merged: merged.length });
  process.exit(a.length || b.length ? 0 : 1);
}

let au = {};
try {
  const obs = (await readFile(OBS, "utf8")).split("\n").filter(Boolean).map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  }).filter(Boolean);
  au = auDates(obs);
} catch {
  /* no observations yet */
}
const sets = merged.map((s) => (au[s.id] ? { ...s, auDate: au[s.id] } : s));
const file =
  "// Written by scripts/sets.mjs. Do not edit by hand.\n" +
  `export const generatedAt = ${JSON.stringify(new Date().toISOString())};\n` +
  `export const generatedSets = ${JSON.stringify(sets, null, 2)};\n`;
await writeFile(OUT, file);
await saveStatus({ wrote: true, merged: sets.length });
console.log(`sets: wrote ${sets.length} sets, ${sets.filter((s) => s.auDate).length} with Australian dates, ${sets.filter((s) => s.conflict).length} conflicts`);
